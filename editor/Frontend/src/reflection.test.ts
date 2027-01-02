import { expect, it, vi } from 'vitest'
import { followScene, on, ReflectionClient, type RemoteObject } from './reflection'
import { BindingClient, Bindings } from './reflectionClient'
import fixture from './dev/reflection.fixture.json'

it('passes live object arguments only to their own reflection session', async () => {
  const schema = structuredClone(fixture)
  Object.assign(schema.functions, {
    alias: { parameters: [{ name: 'source', type: 'Actor', required: true }], returnType: 'Actor' },
  })
  const ref = { $ref: '1', $type: 'Actor' }
  const send = vi.fn().mockResolvedValue(ref)
  const api = new Bindings(schema, send)
  const original = api.object('Actor', ref)
  const alias = await api.functions.alias<RemoteObject>({ args: [original] })
  expect(send).toHaveBeenCalledWith('invoke', expect.objectContaining({ args: [ref] }))
  expect(alias.type).toBe('Actor')
  await expect(api.functions.alias({ args: [api.object('Scene', ref)] })).rejects.toThrow(/Actor/)
  const foreign = new Bindings(schema, send).object('Actor', ref)
  await expect(api.functions.alias({ kwargs: { source: foreign } })).rejects.toThrow(/session/)
  await original.release()
  await expect(api.functions.alias({ args: [original] })).rejects.toThrow(/reference/)
  expect(send).toHaveBeenCalledTimes(2)
})

it('binds new names from metadata once per document and discards stale references', async () => {
  const schema = structuredClone(fixture)
  Object.assign(schema.types.Actor.methods, { rename: {
    parameters: [{ name: 'label', type: 'string', required: true }], returnType: 'void',
  } })
  let version = 0
  const call = vi.fn().mockResolvedValueOnce(schema).mockResolvedValueOnce(null)
  const client = new ReflectionClient(call, () => version)
  const [first, second] = await Promise.all([client.bind(), client.bind()])
  expect(first).toBe(second)
  expect(call).toHaveBeenCalledTimes(1)
  const actor = first.actor(1, 2)
  expect(Object.keys(actor.properties)).toEqual(Object.keys(schema.types.Actor.properties))
  expect(actor.properties.id.writable).toBe(false)
  await actor.methods.rename({ args: ['after'] })
  expect(call).toHaveBeenLastCalledWith('invoke', expect.objectContaining({
    target: { scene: 1, actor: 2 }, name: 'rename', args: ['after'],
  }))
  version++
  await expect(actor.properties.id.get()).rejects.toThrow(/session/i)
  call.mockResolvedValueOnce(fixture)
  const fresh = await client.bind()
  expect(fresh.actor(1, 2).methods.rename).toBeUndefined()
  expect(call).toHaveBeenCalledTimes(3)
})

it('retries a failed description and rejects invalid requests before sending any writes', async () => {
  const call = vi.fn().mockRejectedValueOnce(Error('offline')).mockResolvedValueOnce(fixture)
  const client = new ReflectionClient(call)
  await expect(client.bind()).rejects.toThrow('offline')
  const api = await client.bind()
  const actor = api.actor(1, 2)
  expect(api.functions['engine.exit']).toBeUndefined()
  expect(actor.methods.constructor).toBeUndefined()
  await expect(actor.update({ name: 'x', id: 3 })).rejects.toThrow(/read.only/i)
  await expect(actor.properties.name.set(42)).rejects.toThrow(/string/)
  await expect(actor.properties.transform.set({ position: [1, 2] })).rejects.toThrow(/Vec3/)
  await expect(actor.properties.mechanics.set({ body: 'unsupported' })).rejects.toThrow(/BodyType/)
  await expect(actor.methods.move()).rejects.toThrow(/input/)
  await expect(api.scene(1).methods.create_actor({ kwargs: { desc: { mechanics: { extra: 1 } } } }))
    .rejects.toThrow(/extra/)
  await expect(api.scene(1).methods.actor_by_id({ args: [1], fields: ['missing'] })).rejects.toThrow(/missing/)
  await expect(api.functions['engine.scenes']({ fields: ['unknown'] })).rejects.toThrow(/unknown/)
  await expect(api.functions['scene.get']({ args: [1], kwargs: { scene: 1 } })).rejects.toThrow(/scene/)
  expect(call).toHaveBeenCalledTimes(2)
})

it('maps nested references and batches property reads and writes', async () => {
  const ref = { $ref: 'test', $type: 'Actor' }
  const call = vi.fn().mockResolvedValueOnce(fixture).mockResolvedValueOnce([ref])
    .mockResolvedValueOnce(['Player', true]).mockResolvedValueOnce([null]).mockResolvedValueOnce(null)
  const api = await new ReflectionClient(call).bind()
  const [actor] = await api.scene(1).properties.actors.get<RemoteObject[]>()
  expect(await actor.read(['name', 'visible'])).toEqual({ name: 'Player', visible: true })
  expect(call).toHaveBeenNthCalledWith(3, 'batch', { calls: [
    { op: 'get', name: 'name', target: ref }, { op: 'get', name: 'visible', target: ref },
  ] })
  await actor.update({ name: 'new' })
  expect(call).toHaveBeenNthCalledWith(4, 'batch', {
    calls: [{ op: 'set', target: ref, name: 'name', value: 'new' }],
  })
  await actor.release()
  await expect(actor.properties.id.get()).rejects.toThrow(/released/)
  expect(call).toHaveBeenCalledTimes(5)
})

it('preserves 64-bit integers without rounding', async () => {
  const large = 9223372036854775807n
  const call = vi.fn().mockResolvedValueOnce(fixture).mockResolvedValue({ $int: '18446744073709551615' })
  const api = await new ReflectionClient(call).bind()
  expect(await api.scene(1).methods.stop_sound({ args: [large] })).toBe(18446744073709551615n)
  expect(call.mock.calls[1][1].args[0]).toEqual({ $int: String(large) })
})

it('does not fall back to business RPC when native reflection is absent', async () => {
  const request = vi.fn()
  vi.stubGlobal('__mockEditorRequest', request)
  try {
    await expect(new ReflectionClient().bind()).rejects.toThrow('Native reflection unavailable')
    expect(request).not.toHaveBeenCalled()
  } finally {
    vi.unstubAllGlobals()
  }
})

it('uses native push without polling and ignores late events after unsubscribe', async () => {
  vi.useFakeTimers()
  const subscribe = vi.fn().mockReturnValue(42)
  const unsubscribe = vi.fn()
  const call = vi.fn()
  vi.stubGlobal('coronaNative', { __reflection: call, __subscribeScene: subscribe, __unsubscribeScene: unsubscribe })
  const stop = followScene(7, vi.fn())
  const first = vi.fn(), second = vi.fn()
  const off = on('scene.changed', first)
  const offB = on('scene.changed', second)
  try {
    await vi.advanceTimersByTimeAsync(2000)
    expect(call).not.toHaveBeenCalled()
    expect(subscribe).toHaveBeenCalledTimes(1)
    const notify = subscribe.mock.calls[0][1]
    const update = { sequence: 1, events: [{ kind: 'ActorCreated', guid: 'a' }] }
    notify(update)
    expect(first).toHaveBeenCalledTimes(2)
    expect(second).toHaveBeenCalledTimes(2)
    off()
    notify({ ...update, sequence: 2 })
    expect(first).toHaveBeenCalledTimes(2)
    expect(second).toHaveBeenCalledTimes(3)
    stop()
    notify({ ...update, sequence: 3 })
    expect(second).toHaveBeenCalledTimes(3)
    expect(unsubscribe).toHaveBeenCalledWith(42)
  } finally {
    off()
    offB()
    stop()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})

it('reads native changes without Python, merges bursts and stops on scene switch', async () => {
  vi.useFakeTimers()
  const schema = structuredClone(fixture)
  Object.assign(schema.types.Scene.methods, { changes_since: {
    parameters: [{ name: 'sequence', type: 'uint64', required: true }], returnType: 'SceneChanges',
  } })
  const event = { kind: 'ActorPropertyChanged', guid: 'box', property: 'transform', operation_id: 'drag' }
  const call = vi.fn().mockResolvedValueOnce(schema)
    .mockResolvedValueOnce({ sequence: 5, events: [] })
    .mockResolvedValueOnce({ sequence: 7, events: [event, event] })
    .mockResolvedValueOnce({ sequence: 8, reset_required: true, events: [] })
    .mockResolvedValue({ sequence: 8, events: [] })
  vi.stubGlobal('coronaNative', { __reflection: call })
  const stop = followScene(7, vi.fn())
  const receive = vi.fn()
  const off = on('scene.changed', receive)
  try {
    await vi.advanceTimersByTimeAsync(150)
    expect(call.mock.calls[2][1]).toMatchObject({ name: 'changes_since', args: [5] })
    expect(receive.mock.calls.map(([m]) => m.reset)).toEqual([true, false, true])
    expect(receive.mock.calls[1][0].fields).toEqual([['box', 'transform', 'drag']])
    stop()
    const count = call.mock.calls.length
    await vi.advanceTimersByTimeAsync(500)
    expect(call).toHaveBeenCalledTimes(count)
  } finally {
    off()
    stop()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})

it('slows idle reads and stops when a destroyed scene expires before its reset event', async () => {
  vi.useFakeTimers()
  const schema = structuredClone(fixture)
  Object.assign(schema.types.Scene.methods, { changes_since: {
    parameters: [{ name: 'sequence', type: 'uint64', required: true }], returnType: 'SceneChanges',
  } })
  let expired = false
  const call = vi.fn(async (op: string, params: Record<string, unknown>) => {
    if (op === 'describe') return schema
    if (params.name === 'engine.scenes') return [{ id: 9 }]
    if (expired) throw Error('stale scene')
    return { sequence: 1, events: [] }
  })
  vi.stubGlobal('coronaNative', { __reflection: call })
  const stop = followScene(7, vi.fn())
  const receive = vi.fn()
  const off = on('scene.changed', receive)
  try {
    await vi.advanceTimersByTimeAsync(500)
    const count = call.mock.calls.length
    await vi.advanceTimersByTimeAsync(199)
    expect(call).toHaveBeenCalledTimes(count)
    expired = true
    await vi.advanceTimersByTimeAsync(1)
    expect(receive).toHaveBeenLastCalledWith(expect.objectContaining({ scene: 7, closed: true }))
    await vi.advanceTimersByTimeAsync(1500)
    expect(call).toHaveBeenCalledTimes(count + 2)
  } finally {
    off()
    stop()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})

it('shares one native revision watch and stops after the last unsubscribe', async () => {
  vi.useFakeTimers()
  let finish!: (revision: number) => void
  const stalled = new Promise<number>(resolve => { finish = resolve })
  const call = vi.fn().mockResolvedValueOnce(fixture).mockResolvedValueOnce(1)
    .mockReturnValueOnce(stalled).mockResolvedValue(3)
  vi.stubGlobal('coronaNative', { __reflection: call })
  const a = vi.fn()
  const b = vi.fn()
  const offA = on('scene.changed', a)
  const offB = on('scene.changed', b)
  try {
    await vi.advanceTimersByTimeAsync(500)
    expect(call).toHaveBeenCalledTimes(3)
    expect(call).toHaveBeenLastCalledWith('invoke', expect.objectContaining({ name: 'scene.revision' }))
    offA()
    finish(2)
    await vi.advanceTimersByTimeAsync(0)
    expect(a).not.toHaveBeenCalled()
    expect(b).toHaveBeenCalledTimes(1)
    offB()
    await vi.advanceTimersByTimeAsync(500)
    expect(call).toHaveBeenCalledTimes(3)
  } finally {
    offA()
    offB()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})

it('binds playback and model lifetime to the correct scene objects', async () => {
  const call = vi.fn().mockResolvedValueOnce(fixture).mockResolvedValue(null)
  const api = await new ReflectionClient(call).bind()
  const actor = api.actor(2, 3)
  await actor.methods.play_animation({ args: ['walk', 0.2] })
  expect(call).toHaveBeenLastCalledWith('invoke', expect.objectContaining({
    name: 'play_animation', target: { scene: 2, actor: 3 }, args: ['walk', 0.2],
  }))
  await api.model(2, 3).methods.release()
  expect(call).toHaveBeenLastCalledWith('invoke', expect.objectContaining({
    name: 'release', target: { scene: 2, model: 3 },
  }))
  await api.camera(2, 3).properties.vision.set({ denoise: false })
  expect(call).toHaveBeenLastCalledWith('set', {
    name: 'vision', target: { scene: 2, camera: 3 }, value: { denoise: false },
  })
})

it('binds an independent host with its own tuple layout and no editor globals', async () => {
  const schema = {
    enums: {}, types: {}, structures: { Pair: { flag: 'bool', n: 'int32' } },
    tuples: { Pair: ['bool', 'int32'] },
    functions: { accept: { parameters: [{ name: 'pair', type: 'Pair', required: true }], returnType: 'void' } },
  }
  const send = vi.fn().mockResolvedValueOnce(schema).mockResolvedValue(null)
  const api = await new BindingClient(Bindings, send).bind()
  await api.functions.accept({ args: [[true, 2]] })
  await expect(api.functions.accept({ args: [[2, true]] })).rejects.toThrow('expects bool')
  expect(send).toHaveBeenCalledTimes(2)
  expect(api).not.toHaveProperty('scene')
})


it('tags only the requested edit, including when calls overlap', async () => {
  const call = vi.fn().mockResolvedValueOnce(fixture).mockResolvedValue(null)
  const actor = (await new ReflectionClient(call).bind()).actor(1, 2)
  await Promise.all([
    actor.properties.name.set('A', 'edit-a'),
    actor.properties.visible.set(false),
    actor.methods.destroy({ operationId: 'edit-b' }),
  ])
  expect(call.mock.calls.slice(1).map(([, p]) => p.operationId)).toEqual(['edit-a', undefined, 'edit-b'])
})

it('routes native camera events independently of actor fields and list resets', async () => {
  const subscribe = vi.fn().mockReturnValue(12)
  vi.stubGlobal('coronaNative', { __reflection: vi.fn(), __subscribeScene: subscribe, __unsubscribeScene: vi.fn() })
  const receive = vi.fn()
  const stop = followScene(9, vi.fn())
  const off = on('scene.changed', receive)
  try {
    await Promise.resolve()
    const notify = subscribe.mock.calls[0][1]
    const camera = { kind: 'CameraChanged', guid: '', property: 'pose', operation_id: 'external' }
    notify({ sequence: 1, events: [camera] })
    expect(receive).toHaveBeenLastCalledWith({ scene: 9, reset: false, camera: true, fields: [] })
    notify({ sequence: 3, events: [camera, { kind: 'ActorCreated', guid: 'box' }] })
    expect(receive).toHaveBeenLastCalledWith({ scene: 9, reset: true, camera: true, fields: [] })
    notify({ sequence: 12, reset_required: true, events: [] })
    expect(receive).toHaveBeenLastCalledWith({ scene: 9, reset: true, camera: true, fields: [] })
  } finally {
    stop()
    off()
    vi.unstubAllGlobals()
  }
})
