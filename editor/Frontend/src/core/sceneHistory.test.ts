import { afterEach, expect, it, vi } from 'vitest'
import { reflection, ReflectionClient } from '../reflection'
import schema from '../dev/reflection.fixture.json'
import { createSceneHistory } from './sceneHistory'

afterEach(() => { vi.restoreAllMocks() })

it('protects later edits, redoes only the target field and rejects a reused actor id', async () => {
  const state: Record<string, unknown> = { guid: 'a', transform: { position: [7, 8, 9] } }
  const client = new ReflectionClient(async (op, params) => {
    if (op === 'describe') return schema
    if (op === 'get') return state[String(params.name)]
    if (op === 'set') { state[String(params.name)] = params.value; return null }
    throw Error(op)
  })
  vi.spyOn(reflection, 'bind').mockImplementation(() => client.bind())
  const history = createSceneHistory()
  history.remember({ scene: 1, actor: 2, guid: 'a', path: ['transform', 'position', 0], before: 1, after: 7 })
  state.transform = { position: [42, 10, 9] }
  await expect(history.apply(false)).rejects.toThrow('保留当前值')
  state.transform = { position: [7, 10, 9] }
  expect(await history.apply(false)).toBe(true)
  expect(state.transform).toEqual({ position: [1, 10, 9] })
  expect(await history.apply(true)).toBe(true)
  expect(state.transform).toEqual({ position: [7, 10, 9] })
  state.guid = 'different'
  await expect(history.apply(false)).rejects.toThrow('保留当前值')
  history.clear()
  expect(await history.apply(false)).toBe(false)
})
