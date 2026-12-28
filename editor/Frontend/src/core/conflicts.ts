import { inject, onScopeDispose, provide, shallowRef, type InjectionKey } from 'vue'
import type { Difference } from './reconcile'

export type Choice = 'local' | 'remote' | 'cancel'
export interface Conflict {
  blocked?: boolean
  proposal?: boolean
  title: string
  subject: string
  fields: Difference[]
  allowRemote: boolean
  cancelHint: string
}
type Resolver = (conflict: Conflict) => Promise<Choice>
const key: InjectionKey<Resolver> = Symbol('conflict resolver')

export function provideConflicts() {
  const active = shallowRef<Conflict | null>(null)
  const queue: { conflict: Conflict; resolve: (choice: Choice) => void }[] = []
  function choose(choice: Choice) {
    queue.shift()?.resolve(choice)
    active.value = queue[0]?.conflict ?? null
  }
  function cancelAll() {
    for (const pending of queue.splice(0)) pending.resolve('cancel')
    active.value = null
  }
  const review: Resolver = conflict => new Promise<Choice>(resolve => {
    queue.push({ conflict, resolve })
    active.value = queue[0].conflict
  })
  provide(key, review)
  onScopeDispose(cancelAll)
  return { active, choose, cancelAll, review }
}

export function useConflictResolver(): Resolver {
  // Isolated panel mounts may not have the workspace dialog.
  return inject(key, async conflict =>
    window.confirm(conflict.title + '\n' + conflict.subject + '\n保留本地修改？') ? 'local' : 'cancel')
}
