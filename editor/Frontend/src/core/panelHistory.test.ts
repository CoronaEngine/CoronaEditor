import { afterEach, expect, it, vi } from 'vitest'
import '../dev/mockNative'
import { corona } from '../corona'
import { reflection } from '../reflection'
import { createSceneHistory } from './sceneHistory'

afterEach(() => vi.restoreAllMocks())

it('recreates a local actor with its GUID and rebinds older field edits to the new handle', async () => {
  const history = createSceneHistory()
  const scene = 1
  const id = await corona.createActor(scene, { name: 'Original' })
  const { guid } = await corona.actorInfo(scene, id)
  await history.trackCreation(scene, id, guid)
  const api = await reflection.bind()
  await api.actor(scene, id).properties.name.set('New')
  history.remember({ scene, actor: id, guid, path: ['name'], before: 'Original', after: 'New' })
  await history.remove(scene, id, guid)
  const find = async () => (await corona.listActors(scene)).find(a => a.guid === guid)
  expect(await find()).toBeUndefined()
  await history.apply(false)
  const restored = await find()
  expect(restored?.name).toBe('New')
  expect(restored?.id).not.toBe(id)
  await history.apply(false)
  expect((await find())?.name).toBe('Original')
  await history.apply(false)
  expect(await find()).toBeUndefined()
  await history.apply(true)
  await history.apply(true)
  expect((await find())?.name).toBe('New')
  await history.apply(true)
  expect(await find()).toBeUndefined()
})

it('does not undo creation over an external property edit', async () => {
  const history = createSceneHistory()
  const id = await corona.createActor(1, { name: 'Box' })
  const { guid } = await corona.actorInfo(1, id)
  await history.trackCreation(1, id, guid)
  await (await reflection.bind()).actor(1, id).properties.visible.set(false)
  await expect(history.apply(false)).rejects.toThrow('已被修改')
  expect((await corona.actorInfo(1, id)).visible).toBe(false)
  await corona.destroyActor(1, id)
})

it('restores just the edited material channel and refuses changes to the same channel', async () => {
  const history = createSceneHistory()
  const id = await corona.createActor(1, {})
  const { guid } = await corona.actorInfo(1, id)
  const target = { documentId: 1, objectId: id }
  history.rememberPanel([{ domain: 'scene', action: 'material.update', target,
    before: [{ name: 'A', base_color: [1, 1, 1, 1] }],
    after: [{ name: 'A', base_color: [0.5, 1, 1, 1] }] }], guid)
  await corona.setMaterials(1, id, [{ name: 'A', base_color: [0.5, 0.2, 1, 1] }])
  await history.apply(false)
  expect((await corona.actorInfo(1, id)).materials?.[0].base_color).toEqual([1, 0.2, 1, 1])
  await corona.setMaterials(1, id, [{ name: 'A', base_color: [0.9, 0.2, 1, 1] }])
  await expect(history.apply(true)).rejects.toThrow('已保留')
  await corona.destroyActor(1, id)
})

it('preflights both environment fields before reverting a light toggle', async () => {
  const history = createSceneHistory()
  const state = await corona.sceneEnvironment(1)
  history.rememberPanel(['sky_intensity', 'sun_intensity'].map(property => ({
    domain: 'scene', action: 'environment.update', target: { documentId: 1, property },
    before: 100, after: 0,
  })))
  await corona.setSceneEnvironment(1, { sky_intensity: 0, sun_intensity: 25 })
  await expect(history.apply(false)).rejects.toThrow('已保留')
  expect((await corona.sceneEnvironment(1)).sky_intensity).toBe(0)
  await corona.setSceneEnvironment(1, { sun_intensity: 0 })
  await history.apply(false)
  expect(await corona.sceneEnvironment(1)).toMatchObject({ sky_intensity: 100, sun_intensity: 100 })
  await corona.setSceneEnvironment(1, { sun_intensity: state.sun_intensity, sky_intensity: state.sky_intensity })
})

it('rolls back the camera pose when the second write fails and keeps the undo step', async () => {
  const history = createSceneHistory()
  const target = { documentId: 1, objectId: 2 }
  history.rememberPanel([
    { domain: 'scene', action: 'camera.pose', target, before: { fov: 60 }, after: { fov: 90 } },
    { domain: 'scene', action: 'camera.view', target, before: { width: 600 }, after: { width: 900 } },
  ])
  vi.spyOn(corona, 'listCameras').mockResolvedValue([{ id: 2, active: true, pose: { fov: 90 }, view: { width: 900 } }])
  const pose = vi.spyOn(corona, 'setCameraPose').mockResolvedValue(undefined)
  vi.spyOn(corona, 'setCameraView').mockRejectedValue(Error('write failed'))
  await expect(history.apply(false)).rejects.toThrow('write failed')
  const lease = pose.mock.calls[0][3]
  expect(lease?.target).toEqual({ documentId: 1, kind: 'camera', objectId: 2 })
  expect(pose).toHaveBeenNthCalledWith(1, 1, 2, { fov: 60 }, lease)
  expect(pose).toHaveBeenNthCalledWith(2, 1, 2, { fov: 90 }, lease)
  expect(history.undoLabel).toBe('相机参数')
})
