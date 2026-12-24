// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import './dev/mockNative'
import { reflection } from './reflection'
import { corona, pickPath } from './corona'

it('uses reflection for scene, actor and sound operations in preview', async () => {
  const scene = await corona.createScene('Test')
  const api = await reflection.bind()
  await api.scene(scene).properties.enabled.set(false)
  expect(await corona.listScenes()).toContainEqual({ id: scene, enabled: false, simulation: false, name: 'Test' })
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

it('preserves all 64 sound handle bits when the stop parameter is signed', async () => {
  const host = globalThis as unknown as { __mockEditorRequest: (op: string, params: unknown) => unknown }
  const transport = vi.spyOn(host, '__mockEditorRequest')
  try {
    await corona.stopSound(1, 0xffffffffffffffffn)
    expect(transport).toHaveBeenCalledWith('reflection.invoke', expect.objectContaining({
      name: 'scene.stop_sound', args: [1, { $int: '-1' }],
    }))
    await expect(corona.stopSound(1, 1n << 64n)).rejects.toThrow()
  } finally {
    transport.mockRestore()
  }
})
