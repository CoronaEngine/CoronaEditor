import { expect, it, vi } from 'vitest'
import { on, ReflectionClient, type RemoteObject } from './reflection'
import { BindingClient, Bindings } from './reflectionClient'
import fixture from './dev/reflection.fixture.json'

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
  expect(await api.functions['scene.stop_sound']({ args: [1, large] })).toBe(18446744073709551615n)
  expect(call.mock.calls[1][1].args[1]).toEqual({ $int: String(large) })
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
