import type { Edit } from '../core/operations'
import type { EditorContext } from '../core/context'
import type { ViewMode } from '../ui/labels'
import config from './intro.json'

interface Rule {
  mode: ViewMode
  requiresActor?: boolean
  selector: string
  accepts: (event: Edit, context: EditorContext, value?: number) => boolean
}

export interface Lesson extends Rule {
  id: string
  title: string
  hint: string
  detail: string
  value?: number
}

// Configuration chooses a known rule. All selectors and checks stay in code.
const rules: Record<string, Rule> = {
  'actor.create': {
    mode: 'scene', selector: '[data-action="new-actor"]',
    accepts: e => e.action === 'actor.create' && !!e.after && typeof e.after === 'object' &&
      !('geometry' in e.after) && !('guid' in e.after),
  },
  'actor.positionX': {
    requiresActor: true, mode: 'scene', selector: '[data-path="transform.position.0"]',
    accepts: (e, context, value) => e.action === 'property.update' && !!context.actor &&
      e.target.objectId === context.actor.id && e.target.property === 'transform.position.0' && e.after === value,
  },
  'blueprint.create': {
    mode: 'blueprint', selector: '[data-action="new-blueprint"]',
    accepts: e => e.action === 'draft.create',
  },
  'blueprint.compile': {
    mode: 'blueprint', selector: '[data-action="compile"]',
    accepts: (e, context) => e.action === 'compile.preview' && e.target.documentId === context.blueprint?.documentId &&
      (e.after as { ok?: boolean })?.ok === true,
  },
  'ui.button': {
    mode: 'ui', selector: '[data-action="add-button"]',
    accepts: (e, context) => e.action === 'draft.edit' && e.target.documentId === context.ui?.screenId &&
      e.before === undefined && (e.after as { type?: string })?.type === 'button',
  },
}

export function loadCourse(input: typeof config) {
  if (!input.id || !input.steps.length || !Number.isInteger(input.version) || input.version < 1 ||
      !Number.isFinite(input.hintDelaySeconds) || input.hintDelaySeconds <= 0) throw Error('教学配置无效')
  const ids = new Set<string>()
  const steps: Lesson[] = input.steps.map(step => {
    if (!step.id || ids.has(step.id) || !Object.hasOwn(rules, step.rule) ||
        (step.rule === 'actor.positionX' && !Number.isFinite(step.value))) throw Error('教学步骤无效 ' + step.id)
    ids.add(step.id)
    return { ...step, ...rules[step.rule] }
  })
  return { ...input, steps }
}

export const course = loadCourse(config)
export const lessons = course.steps

export function completed(lesson: Lesson, edit: Edit, context: EditorContext) {
  return context.projectOpen && !context.playing && context.mode === lesson.mode && edit.domain === lesson.mode &&
    (edit.domain !== 'scene' || edit.target.documentId === context.sceneId) &&
    lesson.accepts(edit, context, lesson.value)
}
