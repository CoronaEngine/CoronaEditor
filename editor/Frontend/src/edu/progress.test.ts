import { afterEach, expect, it, vi } from 'vitest'
import type { RecordedEdit } from '../core/operations'
import { progressFor } from './progress'
import config from './intro.json'
import { loadCourse } from './lessons'

const local: RecordedEdit = { id: 'local', source: 'user', status: 'success', domain: 'project',
  timestamp: 1, action: 'client.attach', target: {}, userId: 'a', clientId: 'tab', sceneId: 'main' }

afterEach(() => localStorage.clear())

it('restores progress from the project journal and isolates users, versions and cached projects', () => {
  const write = vi.fn()
  progressFor('A', local, [], write).save(['actor.create', 'unknown'])
  const row = { ...local, ...write.mock.calls[0][0] }
  expect(row.after).toEqual(['actor.create'])
  expect(progressFor('B', local, [], write).completed).toEqual([])
  expect(progressFor('A', { ...local, userId: 'b' }, [row], write).completed).toEqual([])
  expect(progressFor('A', local, [], write).completed).toEqual(['actor.create'])
  localStorage.clear()
  expect(progressFor('A', local, [{ ...row, target: { documentId: 'intro@0' } }], write).completed).toEqual([])
  expect(progressFor('A', local, [{ ...row, source: 'external-agent' }], write).completed).toEqual([])
  expect(progressFor('A', local, [row], write).completed).toEqual(['actor.create'])
})

it('uses a persistent per-project browser profile for anonymous sessions', () => {
  const write = vi.fn()
  const anon = { ...local, userId: null }
  progressFor('A', anon, [], write).save(['ui.button'])
  const row = { ...anon, ...write.mock.calls[0][0] }
  expect(progressFor('A', { ...anon, clientId: 'new' }, [row], write).completed).toEqual(['ui.button'])
  localStorage.clear()
  expect(progressFor('A', anon, [row], write).completed).toEqual([])
})

it('rejects duplicate ids, unknown rules and missing position parameters', () => {
  const step = config.steps[0]
  expect(() => loadCourse({ ...config, steps: [step, step] })).toThrow()
  expect(() => loadCourse({ ...config, steps: [{ ...step, rule: '__proto__' }] })).toThrow()
  expect(() => loadCourse({ ...config, steps: [{ ...step, rule: 'actor.positionX' }] })).toThrow()
})
