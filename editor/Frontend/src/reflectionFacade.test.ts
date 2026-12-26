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
