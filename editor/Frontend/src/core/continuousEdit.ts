import type { EditLease } from './actorLease'
import { recordEdit, type Edit } from './operations'

// The viewport and slider each serialize samples. Keep one lease while input
// is flowing and persist only the first and last value of each property.
export function continuousEdit() {
  let current: {
    journal: typeof recordEdit
    lease: EditLease
    key: string
    changes: Map<string, Edit>
  } | undefined
  let timer: ReturnType<typeof setTimeout> | undefined

  function finish(cancel = false) {
    clearTimeout(timer)
    if (!current) return
    const { journal, changes, lease } = current
    current = undefined
    journal.group([...changes.values()], lease)
    return lease.finish(cancel)
  }

  async function run<T>(target: Edit['target'],
    apply: (lease: EditLease | undefined, collect: (edits: Edit[]) => void) => Promise<T>) {
    const journal = recordEdit
    if (!journal.coordinated) return apply(undefined, edits => journal.group(edits))
    clearTimeout(timer)
    const key = JSON.stringify(target)
    if (current && (current.key !== key || current.journal !== journal)) await finish()
    if (!current) {
      const lease = await journal.reserve(target)
      current = { journal, lease, key, changes: new Map() }
    }
    const batch = current
    try {
      batch.lease.check()
      const result = await apply(batch.lease, edits => {
        for (const edit of edits) {
          const name = edit.target.property ?? edit.action
          const first = batch.changes.get(name)
          batch.changes.set(name, first ? { ...edit, before: first.before } : edit)
        }
      })
      if (current === batch) timer = setTimeout(() => void finish(), 180)
      return result
    } catch (error) {
      if (current === batch) await finish(true)
      throw error
    }
  }
  return { run, finish }
}
