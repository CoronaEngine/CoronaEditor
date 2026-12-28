import { inject, provide, onScopeDispose, watch, type ComputedRef, type InjectionKey } from 'vue'
import type { EditorContext } from './context'
import { onEdit, type Edit } from './operations'

interface Task {
  courseId: string
  version: number
  lessonId: string
  title: string
  hint: string
  completed: string[]
  total: number
}

// Local, read-only handoff. Never expose the RPC token, complete document
// payloads or writable Vue objects to a caller.
const readerKey: InjectionKey<ReturnType<typeof provideAgentContext>> = Symbol('agent context')

export function useAgentContext() {
  const read = inject(readerKey)
  if (!read) throw Error('Agent context requires an editor workspace')
  return read
}

export function provideAgentContext(context: ComputedRef<EditorContext>, task: () => Task | null,
  pending: () => string[]) {
  const recent: Pick<Edit, 'domain' | 'action' | 'target'>[] = []
  watch(() => [context.value.projectEpoch, context.value.sceneId, context.value.playing] as const,
    (next, previous) => {
      if (next.some((item, i) => previous[i] !== item)) recent.length = 0
    }, { flush: 'sync' })
  onScopeDispose(onEdit(({ domain, action, target }) => {
    const state = context.value
    if (!state.projectOpen || state.playing || domain === 'project' ||
        (domain === 'scene' && target.documentId !== state.sceneId)) return
    recent.push({ domain, action, target: { ...target } })
    if (recent.length > 12) recent.shift()
  }))
  let closed = false
  onScopeDispose(() => { closed = true })
  const read = () => {
    if (closed) return null
    const state = context.value
    if (!state.projectOpen || state.playing || state.sceneId === null) return null
    return JSON.parse(JSON.stringify({
      projectEpoch: state.projectEpoch, sceneId: state.sceneId, mode: state.mode, panel: state.panel,
      dirty: state.dirty, actor: state.actor, camera: state.camera, blueprint: state.blueprint,
      ui: state.ui, task: task(), recent, pendingRefresh: pending(),
    })) as Pick<EditorContext, 'projectEpoch' | 'sceneId' | 'mode' | 'panel' | 'dirty' |
      'actor' | 'camera' | 'blueprint' | 'ui'> & { task: Task | null; recent: typeof recent; pendingRefresh: string[] }
  }
  provide(readerKey, read)
  return read
}
