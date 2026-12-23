// @vitest-environment happy-dom
import { expect, it } from 'vitest'
import './dev/mockNative'
import { corona } from './corona'

it('uses reflection for scene, actor and sound operations in preview', async () => {
  const scene = await corona.createScene('Test')
  await corona.setSceneEnabled(scene, false)
  expect(await corona.listScenes()).toContainEqual({ id: scene, enabled: false, simulation: false, name: 'Test' })
  const id = await corona.createActor(scene, { name: 'Test' })
  await corona.setActorName(scene, id, 'Player')
  expect(await corona.actorProperties(scene, id)).toMatchObject({ name: 'Player', has_body: true })
  expect(await corona.listActors(scene)).toContainEqual(expect.objectContaining({ id, asset: 'ready' }))
  await corona.destroyActor(scene, id)
  expect(await corona.listActors(scene)).toEqual([])
  expect(await corona.soundCount(scene)).toBe(0)
  await corona.destroyScene(scene)
})
