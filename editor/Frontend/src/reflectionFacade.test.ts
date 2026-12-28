// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import './dev/mockNative'
import { reflection } from './reflection'
import { corona, pickPath } from './corona'

async function createTestScene(name: string) {
  const api = await reflection.bind()
  return (await api.functions['engine.create_scene']<{ id: number }>({ args: [name], fields: ['id'] })).id
}

it('uses reflection for scene, actor and sound operations in preview', async () => {
  const scene = await createTestScene('Test')
  const api = await reflection.bind()
  await api.scene(scene).properties.enabled.set(false)
  expect(await api.functions['engine.scenes']({ fields: ['id', 'name', 'enabled', 'simulation_enabled'] })).toContainEqual({ id: scene, enabled: false, simulation_enabled: false, name: 'Test' })
  const id = await corona.createActor(scene, { name: 'Test' })
  const actor = api.actor(scene, id)
  await actor.properties.name.set('Player')
  expect(await actor.read(['name', 'has_body'])).toMatchObject({ name: 'Player', has_body: true })
  expect(await corona.listActors(scene)).toContainEqual(expect.objectContaining({ id, asset: 'ready' }))
  await corona.destroyActor(scene, id)
  expect(await corona.listActors(scene)).toEqual([])
  expect(await corona.soundCount(scene)).toBe(0)
  await corona.destroyScene(scene)
})

it('keeps concurrent picker replies with the originating request', async () => {
  const native = (window as unknown as { coronaNative: Record<string, unknown> }).coronaNative
  const original = native['editor.pick_path']
  const replies: Array<(path: string | null) => void> = []
  native['editor.pick_path'] = () => new Promise(resolve => replies.push(resolve))
  try {
    const first = pickPath('a')
    const second = pickPath('b')
    replies[1](null)
    replies[0]('/chosen')
    await expect(first).resolves.toBe('/chosen')
    await expect(second).resolves.toBeNull()
  } finally {
    native['editor.pick_path'] = original
  }
})

it('preserves all 64 sound handle bits when stopping a sound', async () => {
  const host = (window as unknown as { coronaNative: Record<string, (...args: unknown[]) => unknown> }).coronaNative
  const transport = vi.spyOn(host, '__reflection')
  try {
    await corona.stopSound(1, 0xffffffffffffffffn)
    expect(transport).toHaveBeenCalledWith('invoke', expect.objectContaining({
      target: { scene: 1 }, name: 'stop_sound', args: [{ $int: '18446744073709551615' }],
    }))
    await expect(corona.stopSound(1, 1n << 64n)).rejects.toThrow()
  } finally {
    transport.mockRestore()
  }
})

it('uses the reflected scene for lighting, materials, models and capture without business RPC', async () => {
  const host = globalThis as unknown as { __mockEditorRequest: (op: string, params: unknown) => unknown }
  const rpc = vi.spyOn(host, '__mockEditorRequest')
  const scene = await createTestScene('Reflection')
  try {
    const lighting = await corona.setSceneEnvironment(scene, { sun_intensity: 0 })
    expect(lighting).toMatchObject({ sun_intensity: 0, sky_intensity: 300, authored_lighting: false })
    const model = await corona.importModel(scene, 'preview.gltf')
    expect(await corona.modelState(scene, model)).toBe('ready')
    const actor = await corona.createActor(scene, { geometry: { model_id: model } })
    await corona.releaseModel(scene, model)
    await corona.setMaterials(scene, actor, [{ name: '*', metallic: 0 }])
    expect((await corona.actorInfo(scene, actor)).materials).toEqual([{ name: '*', metallic: 0 }])
    expect((await corona.animationState(scene, actor)).clips).toEqual([])
    const shot = await corona.requestScreenshot(scene, { path: 'test.png' })
    expect((await corona.screenshotState(scene, shot)).path).toBe('test.png')
    expect(rpc).not.toHaveBeenCalled()
  } finally {
    await corona.destroyScene(scene)
    rpc.mockRestore()
  }
})

it('refuses unleased native writes at the shared facade when the coordinator reports a conflict', async () => {
  const { bindJournal } = await import('./core/operations')
  const api = vi.spyOn(reflection, 'bind')
  const scopes: unknown[] = []
  vi.stubGlobal('__mockEditorRequest', (method: string, input: { target: unknown }) => {
    if (method === 'editor.session') return 'active'
    scopes.push(input.target)
    throw Object.assign(Error('busy'), { code: 'CONFLICT' })
  })
  bindJournal(1)
  try {
    const writes = [
      () => corona.setMaterials(1, 2, []), () => corona.setAnimationSpeed(1, 2, 1),
      () => corona.createActor(1, { name: 'new' }), () => corona.importModel(1, 'example.fbx'),
      () => corona.releaseModel(1, 9), () => corona.setSceneEnvironment(1, { sky_intensity: 1 }),
      () => corona.setCameraPose(1, 2, { fov: 60 }), () => corona.destroyCamera(1, 2),
      () => corona.stopSound(1, 5), () => corona.destroyScene(1),
    ]
    for (const fn of writes) await expect(fn()).rejects.toMatchObject({ code: 'CONFLICT' })
    expect(api).not.toHaveBeenCalled()
    expect(scopes).toEqual([
      { documentId: 1, objectId: 2, property: 'materials' },
      { documentId: 1, objectId: 2, property: 'animation' },
      ...Array(3).fill({ documentId: 1, kind: 'assets' }),
      { documentId: 1, kind: 'environment' },
      { documentId: 1, kind: 'camera', objectId: 2 },
      { documentId: 1, kind: 'camera' },
      { documentId: 1, kind: 'audio' },
      { documentId: 1, kind: 'scene' },
    ])
  } finally {
    bindJournal(null)
    api.mockRestore()
    vi.unstubAllGlobals()
  }
})

it('edits a temporary scene and undoes a batch with Python disconnected', async () => {
  const { bindJournal } = await import('./core/operations')
  const operations = await import('./core/operations')
  const rpc = vi.fn(() => { throw Error('No Python') })
  vi.stubGlobal('__mockEditorRequest', rpc)
  const scene = await createTestScene('Temporary')
  bindJournal(scene, false)
  try {
    const first = await corona.createActor(scene, { name: 'Box', guid: 'a' })
    const second = await corona.createActor(scene, { name: 'Ball', guid: 'b' })
    const run = operations.recordEdit.sceneBatch
    const commands = [
      { kind: 'actor.set', actor: first, guid: 'a', property: 'transform.position.0', expected: 0, value: 5 },
      { kind: 'actor.set', actor: first, guid: 'a', property: 'transform.scale.1', expected: 1, value: 2 },
      { kind: 'actor.set', actor: second, guid: 'b', property: 'name', expected: 'Ball', value: 'New' },
    ] satisfies import('./core/agentTasks').ActorCommand[]
    const guard = () => {}
    let checks = 0
    await expect(run({ commands, taskId: 'interrupted' }, () => {
      if (++checks === 3) throw Error('interrupted')
    })).rejects.toThrow('interrupted')
    expect((await corona.actorInfo(scene, first)).transform.position?.[0]).toBe(0)
    const id = await run({ commands, taskId: 'offline' }, guard)
    expect((await corona.actorInfo(scene, first)).transform).toMatchObject({ position: [5, 0, 0], scale: [1, 2, 1] })
    const name = (await reflection.bind()).actor(scene, second).properties.name
    await name.set('External')
    await expect(run({ transactionId: id, redo: false }, guard)).rejects.toMatchObject({ code: 'CONFLICT' })
    await name.set('New')
    await run({ transactionId: id, redo: false }, guard)
    expect(await name.get()).toBe('Ball')
    await run({ transactionId: id, redo: true }, guard)
    expect(await name.get()).toBe('New')
    await corona.destroyScene(scene)
    expect(rpc).not.toHaveBeenCalled()
  } finally {
    bindJournal(null)
    vi.unstubAllGlobals()
  }
})
