import { editorConnection } from '../editorRpc'
import type { RecordedEdit, openJournal } from './operations'

export type Surface = 'ui' | 'blueprint' | 'scene'
export interface Update {
  domains: Set<Surface>
  label: string
  undoId?: string
}

function affected(row: RecordedEdit, scene: number): Surface[] {
  if (row.domain === 'scene' && (row.status === 'success' || row.status === 'queued') &&
      String(row.target?.documentId) === String(scene) && !row.action.includes('conflict')) return ['scene']
  if (row.status !== 'success') return []
  if ((row.domain === 'ui' || row.domain === 'blueprint') &&
      (row.action === 'save' || row.action === 'delete')) return [row.domain]
  if (row.domain === 'project' && ['transaction.undo', 'transaction.redo'].includes(row.action)) {
    const result: Surface[] = []
    if (row.files?.some(path => path.startsWith('ui/'))) result.push('ui')
    if (row.files?.some(path => path.startsWith('blueprints/'))) result.push('blueprint')
    return result
  }
  return []
}

export function collectUpdates(rows: RecordedEdit[], local: RecordedEdit, cursor: string, scene: number) {
  const updates = new Map<string, Update>()
  // Journal order is authoritative even when several clients share a timestamp.
  for (const row of rows.slice(rows.findIndex(item => item.id === cursor) + 1)) {
    if (!row.clientId || row.clientId === local.clientId && row.source === 'user') continue
    const domains = affected(row, scene)
    if (!domains.length) continue
    const agent = row.source === 'external-agent' || row.source === 'builtin-ai'
    const label = (agent ? 'Agent ' : '用户 ') + (agent && row.agentId || row.userId || row.clientId.slice(-8))
    const key = JSON.stringify([row.clientId, row.userId, row.agentId, row.transactionId || row.id])
    let update = updates.get(key)
    if (!update) {
      update = { label, domains: new Set() }
      updates.set(key, update)
    }
    for (const domain of domains) update.domains.add(domain)
    if (agent && local.userId && row.userId === local.userId && row.transactionId &&
        (row.domain === 'ui' || row.domain === 'blueprint')) update.undoId = row.transactionId
    if (update.domains.has('scene')) delete update.undoId
  }
  return [...updates.values()]
}

// The existing RPC only supports a bounded recent window, not a push stream.
// Avoid overlapping reads and slow down on large windows or transport errors.
export function watchUpdates(journal: Pick<ReturnType<typeof openJournal>, 'attach' | 'recent'>,
  scene: number, notify: (updates: Update[]) => void,
  ready?: (local: RecordedEdit, rows: RecordedEdit[]) => void) {
  let initialized: RecordedEdit | undefined
  let local: RecordedEdit | undefined
  let cursor = ''
  let stopped = false
  let reading = false
  let timer = 0
  let lastRead = 0
  let connection = 0
  async function poll() {
    if (reading || stopped) return
    window.clearTimeout(timer)
    reading = true
    let delay = 5000
    let retry = false
    async function identify() {
      local = await journal.attach()
      connection = editorConnection()
      if (local && !cursor) cursor = local.id
    }
    try {
      if (!local || connection !== editorConnection()) await identify()
      if (!local || stopped) return
      if (!document.hidden) {
        const rows = await journal.recent()
        if (stopped) return
        // A reconnect during the read assigns a new transport identity.
        if (connection !== editorConnection()) await identify()
        if (!local || stopped) return
        if (initialized !== local) {
          ready?.(local, rows)
          initialized = local
        }
        const updates = collectUpdates(rows, local, cursor, scene)
        if (updates.length) notify(updates)
        cursor = rows.at(-1)?.id ?? cursor
        delay += rows.length * 15
        lastRead = Date.now()
      }
    } catch (error) {
      if (!stopped) console.warn('Editor collaboration unavailable', error)
      retry = true
      delay = 30000
    } finally {
      reading = false
      if (!stopped && (local || retry)) timer = window.setTimeout(poll, delay)
    }
  }
  function resume() {
    if (!document.hidden && local && Date.now() - lastRead > 1000) void poll()
  }
  window.addEventListener('focus', resume)
  document.addEventListener('visibilitychange', resume)
  void poll()
  return () => {
    stopped = true
    window.clearTimeout(timer)
    window.removeEventListener('focus', resume)
    document.removeEventListener('visibilitychange', resume)
  }
}
