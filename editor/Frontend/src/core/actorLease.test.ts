import { afterEach, expect, it, vi } from 'vitest'
import { bindJournal, mcpOnline, recordEdit } from './operations'

const target = { documentId: 1, objectId: 7, property: 'transform.position.0' }
afterEach(() => {
  bindJournal(null)
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function mockRpc(refuse = '') {
  const actions: string[] = []
  vi.stubGlobal('__mockEditorRequest', (name: string, payload: { action: string; leaseId?: string }) => {
    if (name === 'editor.session') return 'project'
    const action = name === 'editor.record' ? 'record' : payload.action
    actions.push(action)
    if (action === refuse) throw Object.assign(Error('occupied'), { code: 'CONFLICT' })
    if (action === 'begin') return { ttl: 30, leaseId: 'secret', transactionId: 'transaction-1' }
    expect(payload.leaseId).toBe('secret')
    return true
  })
  bindJournal(1)
  return actions
}

it('orders the journal change before release and renews long gestures', async () => {
  vi.useFakeTimers()
  const actions = mockRpc()
  await recordEdit.withActor(target, async lease => {
    await vi.advanceTimersByTimeAsync(10000)
    lease.check()
    expect(lease.operationId).toBe('transaction-1')
    recordEdit({ domain: 'scene', action: 'property.update', target }, lease)
  })
  await vi.advanceTimersByTimeAsync(40000)
  expect(actions).toEqual(['begin', 'renew', 'record', 'end'])
})

it('rejects a busy target without running the setter', async () => {
  const actions = mockRpc('begin')
  const write = vi.fn()
  await expect(recordEdit.withActor(target, write)).rejects.toMatchObject({ code: 'CONFLICT' })
  expect(write).not.toHaveBeenCalled()
  expect(actions).toEqual(['begin'])
})

it('stops writes on failed renewal and cancels only once', async () => {
  vi.useFakeTimers()
  const actions = mockRpc('renew')
  const lost = vi.fn()
  const lease = await recordEdit.reserve(target, lost)
  await vi.advanceTimersByTimeAsync(10001)
  expect(lost).toHaveBeenCalledOnce()
  expect(lease.check).toThrow()
  await lease.finish(false)
  await lease.finish(true)
  expect(actions).toEqual(['begin', 'renew', 'cancel'])
})

it('rejects the old project after a session switch', async () => {
  const actions = mockRpc()
  const lease = await recordEdit.reserve(target)
  bindJournal(null)
  expect(lease.check).toThrow()
  await lease.finish(true)
  expect(actions).toEqual(['begin', 'cancel'])
})

it('does not allow a camera lease to authorize an actor with the same id or camera deletion', async () => {
  const actions = mockRpc()
  const camera = { documentId: 1, kind: 'camera', objectId: 7 } as const
  await recordEdit.withResource(camera, async lease => {
    lease.check(camera)
    expect(() => lease.check(target)).toThrow()
    expect(() => lease.check({ ...camera, objectId: 8 })).toThrow()
    expect(() => lease.check({ documentId: 1, kind: 'camera' })).toThrow()
  })
  expect(actions).toEqual(['begin', 'end'])
})

it('orders local camera creation requests even when the first fails', async () => {
  const actions = mockRpc()
  const scope = { documentId: 1, kind: 'camera' } as const
  const first = recordEdit.withResource(scope, async () => { throw Error('native refused') })
  const second = recordEdit.withResource(scope, async () => 42)
  await expect(first).rejects.toThrow('native refused')
  expect(await second).toBe(42)
  expect(actions).toEqual(['begin', 'cancel', 'begin', 'end'])
})

it('holds one renewable lease for a continuous edit and journals the first and final values', async () => {
  const { continuousEdit } = await import('./continuousEdit')
  vi.useFakeTimers()
  const actions = mockRpc()
  const samples = continuousEdit()
  const edits = vi.fn()
  const { onEdit } = await import('./operations')
  const stop = onEdit(edits)
  try {
    const scope = { documentId: 1, kind: 'environment' } as const
    for (let i = 0; i < 4; i++) {
      await samples.run(scope, async (lease, collect) => {
        lease!.check(scope)
        collect([{ domain: 'scene', action: 'environment.update',
          target: { ...scope, property: 'sky_intensity' }, before: i, after: i + 1 }])
      })
      await vi.advanceTimersByTimeAsync(60)
    }
    expect(actions).toEqual(['begin'])
    await vi.advanceTimersByTimeAsync(180)
    expect(actions).toEqual(['begin', 'record', 'end'])
    expect(edits).toHaveBeenCalledOnce()
    expect(edits.mock.calls[0][0]).toMatchObject({ before: 0, after: 4 })
  } finally { stop() }
})

it('switches lease coordination in the existing journal only after the listener confirms its state', async () => {
  const actions: string[] = []
  const state = (phase: string) => ({ phase, url: '', error: '' })
  vi.stubGlobal('__mockEditorRequest', (name: string, payload: { action?: string }) => {
    if (name === 'editor.session') return { token: 'archive', mcp: false, mcpState: state('off') }
    if (name === 'editor.mcp') {
      actions.push(payload.action ?? 'status')
      return state(payload.action === 'start' ? 'starting' : payload.action === 'stop' ? 'off' : 'on')
    }
    if (name === 'editor.lease') {
      actions.push(payload.action!)
      return { leaseId: 'lease', ttl: 30 }
    }
    throw Error(name)
  })
  bindJournal(1)
  const journal = recordEdit
  await journal.startupWarning
  await journal.toggleMcp()
  expect(mcpOnline.value).toBe(true)
  await journal.withActor(target, async lease => expect(lease.id).toBe('lease'))
  await journal.toggleMcp()
  expect(mcpOnline.value).toBe(false)
  await journal.withActor(target, async lease => expect(lease.id).toBeUndefined())
  expect(actions).toEqual(['start', 'status', 'begin', 'end', 'stop'])
})

it('undoes local and coordinated transactions after switching MCP in either direction', async () => {
  const { reflection, ReflectionClient } = await import('../reflection')
  const schema = (await import('../dev/reflection.fixture.json')).default
  let visible = true
  const client = new ReflectionClient(async (op, params) => {
    if (op === 'describe') return schema
    if (op === 'batch') return ['g', visible]
    if (op === 'set') { visible = params.value as boolean; return null }
    throw Error(op)
  })
  const bind = vi.spyOn(reflection, 'bind').mockImplementation(() => client.bind())
  const rpc = vi.fn((method: string, params: { action?: string }) => {
    if (method === 'editor.session') return { token: 'archive', mcp: false, mcpState: { phase: 'off' } }
    if (method === 'editor.mcp') return { phase: params.action === 'start' ? 'on' : 'off' }
    if (method === 'editor.lease') return { leaseId: 'reserved', ttl: 30 }
    if (method === 'editor.record') return true
    if (method === 'editor.scene_commit' || method === 'editor.scene_history') {
      return { transactionId: 'remote', queued: true, count: 1 }
    }
    throw Error(method)
  })
  vi.stubGlobal('__mockEditorRequest', rpc)
  bindJournal(1)
  const write = () => recordEdit.sceneBatch({ taskId: 'task', commands: [{
    kind: 'actor.set', actor: 7, guid: 'g', property: 'visible', expected: true, value: false,
  }] }, () => {})
  const undo = (transactionId: string) => recordEdit.sceneBatch({ transactionId, redo: false }, () => {})
  try {
    const local = await write()
    expect(visible).toBe(false)
    await recordEdit.toggleMcp()
    await undo(local)
    expect(visible).toBe(true)
    expect(rpc).toHaveBeenCalledWith('editor.lease', expect.objectContaining({ action: 'begin' }))
    const remote = await write()
    await recordEdit.toggleMcp()
    await undo(remote)
    expect(rpc).toHaveBeenCalledWith('editor.scene_history', expect.objectContaining({ transactionId: 'remote' }))
  } finally { bind.mockRestore() }
})

it('keeps archive writes without asking for a lease when MCP is disabled', async () => {
  const rpc = vi.fn((name: string) => name === 'editor.session' ? { token: 'archive', mcp: false } : true)
  vi.stubGlobal('__mockEditorRequest', rpc)
  bindJournal(1)
  await recordEdit.withActor(target, async lease => {
    expect(lease.id).toBeUndefined()
    expect(lease.operationId).toBeTruthy()
    recordEdit({ domain: 'scene', action: 'property.update', target }, lease)
  })
  expect(rpc.mock.calls.map(([name]) => name)).toEqual(['editor.session', 'editor.record'])
})
