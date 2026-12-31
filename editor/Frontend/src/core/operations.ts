import { computed, shallowRef } from 'vue'
import { nativeBatches } from './nativeBatch'
import type { ActorCommand } from './agentTasks'
import type { DocumentWrite, CommitResult } from './documentCommit'
import { reserveActor, type EditLease } from './actorLease'
import { hasEditorRpc, request } from '../editorRpc'

export interface Edit {
  domain: 'scene' | 'ui' | 'asset' | 'blueprint' | 'project'
  action: string
  target: { documentId: number | string; kind?: 'actor' | 'camera' | 'environment' | 'assets' | 'audio' | 'scene' | 'scenes'; objectId?: number | string; property?: string }
  before?: unknown
  after?: unknown
}

// Ownership is supplied by the runtime, never taken from an Edit payload.
// Legacy journal entries may have no attribution.
export interface RecordedEdit extends Omit<Edit, 'target'> {
  id: string
  timestamp: number
  target: Partial<Edit['target']>
  status: string
  source: 'user' | 'builtin-ai' | 'external-agent'
  sceneId?: string | null
  sessionId?: string
  clientId?: string | null
  userId?: string | null
  agentId?: string | null
  taskId?: string | null
  editId?: string
  editIds?: string[]
  files?: string[]
  transactionId?: string
}

type HistoryFilter = Partial<Pick<RecordedEdit,
  'clientId' | 'userId' | 'agentId' | 'taskId' | 'transactionId' | 'domain'>>

const listeners = new Set<(edit: Edit) => void>()
type McpState = { phase: 'on' | 'off' | 'starting' | 'stopping' | 'error' | 'stdio'; url: string; error: string }
export const mcpState = shallowRef<McpState>()
export const mcpOnline = computed(() => ['on', 'stdio'].includes(mcpState.value?.phase ?? ''))
export const mcpChanging = computed(() => ['starting', 'stopping'].includes(mcpState.value?.phase ?? ''))

interface SessionInfo {
  mcpState?: McpState
  token: string
  mcp: boolean
  mixedCommit?: boolean
  journal?: { interrupted: { transactionId: string }[]; persistenceError: boolean }
}
export function onEdit(listener: (edit: Edit) => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// Capture the session before awaiting an engine write. Late completions cannot
// be attributed to a different project, even if its scene ID is reused.
export function openJournal(scene: number | null, archive = true) {
  let resolved: string | null = null
  let unavailable = false
  const coordinated = archive && scene !== null && hasEditorRpc()
  const localBatch = scene === null ? null : nativeBatches(scene)
  let mcp = false
  let mixedCommit = false
  let warning = ''
  const session = coordinated
    ? request<string | null | SessionInfo>('editor.session', { scene, capabilities: true })
      .then(info => {
        // Older services do not advertise capabilities. Keep their lease checks.
        mcp = typeof info === 'string' || !!info?.mcp
        if (record === recordEdit && typeof info === 'object' && info?.mcpState) {
          void syncMcp(info.mcpState)
        }
        mixedCommit = typeof info === 'object' && info?.mixedCommit === true
        const status = typeof info === 'object' ? info?.journal : undefined
        if (status?.persistenceError) warning = '无法读取操作日志，请核对存档权限。'
        else if (status?.interrupted.length) warning = '发现 ' + status.interrupted.length + ' 项未确认完成的联合事务，请核对场景和文档后再继续。'
        return typeof info === 'string' ? info : info?.token ?? null
      }).catch(error => {
        unavailable = true
        console.warn('Editor journal unavailable', error)
        return null
      })
    : Promise.resolve(null)
  async function syncMcp(state: McpState) {
    try {
      while (record === recordEdit) {
        mcpState.value = state
        mcp = state.phase !== 'off' && state.phase !== 'error'
        if (!mcpChanging.value) return
        await new Promise(resolve => setTimeout(resolve, 200))
        if (record !== recordEdit) return
        state = await request<McpState>('editor.mcp')
      }
    } catch (e) {
      // A lost response cannot prove the listener stopped. Keep lease checks enabled.
      if (record === recordEdit) mcpState.value = { phase: 'error', url: '', error: String(e) }
    }
  }
  async function toggleMcp() {
    const state = mcpState.value
    if (!state || mcpChanging.value || state.phase === 'stdio' || record !== recordEdit) return
    const start = !mcpOnline.value
    mcp = true
    mcpState.value = { ...state, phase: start ? 'starting' : 'stopping', error: '' }
    try {
      await syncMcp(await request<McpState>('editor.mcp', { action: start ? 'start' : 'stop' }))
    } catch (e) {
      if (record === recordEdit) mcpState.value = { phase: 'error', url: '', error: String(e) }
    }
  }
  async function reserve(target: Edit['target'], lost?: () => void) {
    const token = await session
    if (unavailable || (coordinated && !token)) throw Error('无法连接编辑协调服务，请重新打开存档')
    if (scene !== null && target.documentId !== scene) throw Error('场景已切换')
    resolved = token
    return reserveActor(mcp ? token : null, target, () => record === recordEdit, lost)
  }
  // Repeated create clicks are distinct commands. Queue local collection
  // writes, but never auto-retry a conflict against another client.
  const collections = new Map<string, Promise<void>>()
  async function withResource<T>(target: Edit['target'], apply: (lease: EditLease) => Promise<T>, signal?: AbortSignal) {
    signal?.throwIfAborted()
    const key = target.kind
    if ((key !== 'assets' && key !== 'camera') || target.objectId !== undefined) {
      return execute(target, apply)
    }
    const previous = collections.get(key)
    let release!: () => void
    const done = new Promise<void>(resolve => { release = resolve })
    collections.set(key, done)
    const finish = () => {
      release()
      if (collections.get(key) === done) collections.delete(key)
    }
    if (previous && signal) {
      // Reject immediately, but keep our place until earlier writes have finished.
      await new Promise<void>((resolve, reject) => {
        const abort = () => { reject(signal.reason) }
        signal.addEventListener('abort', abort, { once: true })
        previous.then(() => {
          signal.removeEventListener('abort', abort)
          if (signal.aborted) finish()
          resolve()
        })
      })
    } else if (previous) await previous
    try {
      signal?.throwIfAborted()
      return await execute(target, apply)
    } finally { finish() }
  }
  async function execute<T>(target: Edit['target'], apply: (lease: EditLease) => Promise<T>) {
    const lease = await reserve(target)
    let cancel = true
    try {
      const result = await apply(lease)
      cancel = false
      return result
    } finally { await lease.finish(cancel) }
  }
  function publish(snapshot: Edit[]) {
    if (record !== recordEdit) return
    for (const edit of snapshot) {
      for (const notify of listeners) {
        try { notify(edit) } catch (reason) { console.error(reason) }
      }
    }
  }

  async function sceneBatch(input: { commands: ActorCommand[]; taskId: string } |
      { transactionId: string; redo: boolean }, guard: () => void) {
    const token = await session
    if (unavailable || (coordinated && !token) || record !== recordEdit || scene === null || !localBatch) throw Error('场景会话已失效')
    // Undo stays with the backend that accepted the original transaction across MCP switches.
    if ('commands' in input ? !mcp : localBatch.owns(input.transactionId)) {
      guard()
      const { id, operation, commands } = mcp
        ? await withResource({ documentId: scene, kind: 'scene' }, lease =>
          localBatch(input, () => { lease.check(); guard() }))
        : await localBatch(input, guard)
      const edits: Edit[] = commands.map(c => ({
        domain: 'scene', action: 'commands' in input ? 'agent.property' : input.redo ? 'property.redo' : 'property.undo',
        target: { documentId: scene, objectId: c.actor, property: c.property },
        before: c.expected, after: c.value,
      }))
      if ('commands' in input) edits.push({ domain: 'project', action: 'agent.applied',
        target: { documentId: scene, objectId: input.taskId }, after: { transactionId: id, count: commands.length } })
      group(edits, undefined, operation, id)
      return id
    }
    guard()
    const method = 'commands' in input ? 'editor.scene_commit' : 'editor.scene_history'
    const result = await request<{ transactionId: string; count: number; queued: boolean }>(
      method, { session: token, scene, ...input })
    if (record !== recordEdit) throw Error('存档已切换')
    if (!result?.transactionId || !result.queued || ('commands' in input
      ? result.count !== input.commands.length : result.transactionId !== input.transactionId)) {
      throw Error('无法确认场景事务结果，请刷新后核对')
    }
    // The runtime has already persisted these changes. Only notify local listeners.
    if ('commands' in input) publish(input.commands.map(cmd => ({
      domain: 'scene', action: 'agent.property',
      target: { documentId: scene, objectId: cmd.actor, property: cmd.property },
      before: cmd.expected, after: cmd.value,
    })))
    return result.transactionId
  }

  const group = (edits: Edit[], lease?: EditLease, operationId = lease?.operationId, relatedTransactionId?: string) => {
    if (!edits.length) return
    // Values can be live Vue proxies or native 64-bit handles. Snapshot before
    // awaiting the session so later form edits cannot rewrite history.
    const snapshot: Edit[] = JSON.parse(JSON.stringify(edits, (_, value) =>
      typeof value === 'bigint' ? value.toString() : value))
    if (lease) for (const edit of snapshot) {
      if (edit.domain === 'scene' || edit.domain === 'asset') {
        edit.target = { ...lease.target, ...edit.target }
      }
    }
    publish(snapshot)
    const write = (token: string | null) => token
      ? request('editor.record', { session: token, scene, edits: snapshot, leaseId: lease?.id, operationId, relatedTransactionId })
      : undefined
    // Send on the same connection before the subsequent lease release.
    const result = lease?.id ? write(resolved) : session.then(write)
    void result?.catch(error => console.warn('Editor journal write failed', error))
  }
  const record = (edit: Edit, lease?: EditLease) => group([edit], lease)
  async function recent(filter: HistoryFilter = {}): Promise<RecordedEdit[]> {
    const token = await session
    if (!token) return []
    return request<RecordedEdit[]>('editor.recent', { ...filter, session: token })
  }
  // Resolve the identity assigned by the RPC transport. The random value only
  // correlates this tab's marker, never authorizes history operations.
  async function attach() {
    const token = await session
    if (!token || scene === null || record !== recordEdit) return
    const nonce = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
    await request('editor.record', { session: token, scene, edits: [{
      domain: 'project', action: 'client.attach', target: { documentId: scene, objectId: nonce },
    }] })
    return (await recent({ domain: 'project' })).find(row => row.action === 'client.attach' &&
      row.target?.objectId === nonce && row.source === 'user' && row.clientId)
  }
  async function history(redo: boolean, transactionId?: string) {
    const token = await session
    if (!token) throw new Error('请先打开存档')
    return request<{ transactionId: string; files: string[]; sceneCount?: number }>(
      redo ? 'editor.redo' : 'editor.undo', { session: token, ...(transactionId ? { transactionId } : {}) })
  }
  async function commit(edits: DocumentWrite[], taskId?: string, commands: ActorCommand[] = []) {
    const token = await session
    if (!token || record !== recordEdit) throw Error('存档会话已变化，已停止提交')
    if (commands.length && !mixedCommit) throw Error('当前存档服务不支持场景与文档联合提交，请升级后重试')
    const response = await request<CommitResult & { sceneCount?: number }>('editor.commit',
      { session: token, edits, ...(taskId && { taskId }), ...(commands.length && { scene, commands }) })
    if (record !== recordEdit) throw Error('存档已切换')
    if (commands.length && response.sceneCount !== commands.length) throw Error('无法确认场景修改，请刷新后核对')
    if (commands.length) publish(commands.map(cmd => ({ domain: 'scene', action: 'agent.property',
      target: { documentId: scene!, objectId: cmd.actor, property: cmd.property },
      before: cmd.expected, after: cmd.value })))
    return response
  }
  return Object.assign(record, { coordinated, toggleMcp, startupWarning: session.then(() => warning),
    sceneBatch, recent, history, group, attach, commit, reserve, withResource, withActor: withResource })
}

export let recordEdit = openJournal(null)
export function bindJournal(scene: number | null, archive = true) {
  mcpState.value = undefined
  recordEdit = openJournal(scene, archive)
}
