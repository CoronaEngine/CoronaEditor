import { expect, it } from 'vitest'
import type { EditorContext } from '../core/context'
import { lessons, completed } from './lessons'

const context: EditorContext = {
  sceneId: 1, mode: 'scene', projectOpen: true, projectEpoch: 1, panel: 'actor', playing: false,
  actor: { id: 3, name: 'Cube', guid: 'a' }, camera: null, dirty: false, error: null,
  blueprint: { documentId: 'bp', name: 'Test', nodeIds: [], diagnostics: [] },
  ui: { screenId: 'hud', screenName: 'HUD', widgetId: null, widgetName: null },
}

it('does not count restoring a previous actor as creating a new one', () => {
  const edit = { domain: 'scene' as const, action: 'actor.create', target: { documentId: 1 },
    after: { guid: 'old', name: 'Box' } }
  expect(completed(lessons[0], edit, context)).toBe(false)
})

it('ignores another actor, another scene, and play mode', () => {
  const edit = { domain: 'scene' as const, action: 'property.update',
    target: { documentId: 1, objectId: 3, property: 'transform.position.0' }, after: 1 }
  expect(completed(lessons[1], edit, context)).toBe(true)
  expect(completed(lessons[1], edit, { ...context, actor: null })).toBe(false)
  expect(completed(lessons[1], edit, { ...context, sceneId: 2 })).toBe(false)
  expect(completed(lessons[1], edit, { ...context, playing: true })).toBe(false)
})

it('requires successful compilation and a newly inserted button on the active screen', () => {
  const edit = { domain: 'blueprint' as const, action: 'compile.preview',
    target: { documentId: 'bp' }, after: { ok: false } }
  expect(completed(lessons[3], edit, { ...context, mode: 'blueprint' })).toBe(false)
  edit.after.ok = true
  expect(completed(lessons[3], edit, { ...context, mode: 'blueprint' })).toBe(true)
  const add = { domain: 'ui' as const, action: 'draft.edit',
    target: { documentId: 'hud', objectId: 'w' }, after: { type: 'button' } }
  expect(completed(lessons[4], add, { ...context, mode: 'ui' })).toBe(true)
  expect(completed(lessons[4], { ...add, before: add.after }, { ...context, mode: 'ui' })).toBe(false)
})
