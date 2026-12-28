import { editorConnection, request } from '../editorRpc'
import type { Edit } from './operations'

export type EditLease = {
  id?: string
  operationId?: string
  target: Edit['target']
  check: (write?: Edit['target']) => void
  finish: (cancel: boolean) => Promise<void>
}

export async function reserveActor(session: string | null, target: Edit['target'],
  current: () => boolean, lost?: () => void): Promise<EditLease> {
  const stale = () => Object.assign(Error('编辑占用已失效，请刷新后重新编辑'), { code: 'CONFLICT' })
  if (!current()) throw stale()
  // Local gestures still share a correlation ID without an MCP reservation.
  if (!session) return { operationId: crypto.randomUUID(), target, check() { if (!current()) throw stale() }, async finish() {} }
  const start = performance.now()
  const response = await request<{ leaseId: string; ttl: number; transactionId?: string }>('editor.lease',
    { session, action: 'begin', domain: 'scene', target })
  if (!response?.leaseId || !(response.ttl > 0)) throw stale()
  const connection = editorConnection()
  const id = response.leaseId
  const ttl = response.ttl * 1000
  let deadline = start + ttl
  let ended = false
  let failed = false
  let timer: ReturnType<typeof setTimeout>
  const send = (action: string) => request('editor.lease', { session, leaseId: id, action })
  function check(write?: Edit['target']) {
    if (write && (target.documentId !== write.documentId ||
        (target.kind ?? 'actor') !== (write.kind ?? 'actor') ||
        target.objectId !== undefined && target.objectId !== write.objectId ||
        target.property !== undefined && target.property.split('.')[0] !== write.property?.split('.')[0])) {
      throw stale()
    }
    if (ended || failed || !current() || connection !== editorConnection() || performance.now() >= deadline) throw stale()
  }
  async function renew() {
    try {
      check()
      const sent = performance.now()
      await send('renew')
      check()
      deadline = sent + ttl
      timer = setTimeout(renew, ttl / 3)
    } catch {
      if (!ended) { failed = true; lost?.() }
    }
  }
  async function finish(cancel: boolean) {
    if (ended) return
    ended = true
    clearTimeout(timer)
    if (connection !== editorConnection()) return
    try { await send(cancel || failed ? 'cancel' : 'end') }
    catch (error) { console.warn('释放编辑占用失败，将自动到期', error) }
  }
  timer = setTimeout(renew, ttl / 3)
  try { check() } catch (error) { await finish(true); throw error }
  return { id, operationId: response.transactionId, target, check, finish }
}
