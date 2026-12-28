import { expect, it, vi } from 'vitest'
import { collectUpdates, watchUpdates } from './collaboration'
import type { RecordedEdit } from './operations'

const row = (id: string, edit: Partial<RecordedEdit> = {}): RecordedEdit => ({
  id, timestamp: 0, target: {}, domain: 'ui', action: 'save', source: 'user',
  status: 'success', clientId: 'other', userId: 'bob', ...edit,
})
const local = row('start', { clientId: 'here', userId: 'alice' })

it('ignores history, own writes, conflicts, drafts and unrelated scenes', () => {
  const rows = [row('old'), local, row('mine', { clientId: 'here' }),
    row('draft', { action: 'draft.edit' }), row('bad', { status: 'conflict' }),
    row('elsewhere', { domain: 'scene', target: { documentId: 2 } })]
  expect(collectUpdates(rows, local, 'start', 1)).toEqual([])
  expect(collectUpdates([...rows, row('other-user')], local, 'start', 1)[0].label).toContain('bob')
})

it('coalesces a shared agent transaction, handles undo, and keeps another user ineligible', () => {
  const agent = { source: 'external-agent' as const, agentId: 'helper', transactionId: 'tx', userId: 'alice' }
  const rows = [local, row('ui', agent), row('bp', { ...agent, domain: 'blueprint' }),
    row('undo', { domain: 'project', action: 'transaction.undo', files: ['ui/doc.json'] }),
    row('actor', { source: 'external-agent', domain: 'scene', action: 'actor_set_visible',
      status: 'queued', target: { documentId: 1 } })]
  const changes = collectUpdates(rows, local, 'start', 1)
  expect(changes).toHaveLength(3)
  expect(changes[0].label).toContain('helper')
  expect(changes[0].domains).toEqual(new Set(['ui', 'blueprint']))
  expect(changes[0].undoId).toBe('tx')
  const mixed = collectUpdates([...rows.slice(0, 3), row('field', { ...agent, domain: 'scene',
    action: 'agent.property', target: { documentId: 1 }, status: 'queued' })], local, 'start', 1)
  expect(mixed[0].domains).toEqual(new Set(['ui', 'blueprint', 'scene']))
  expect(mixed[0].undoId).toBe('tx')
  expect(changes[1].domains).toEqual(new Set(['ui']))
  expect(changes[2].domains).toEqual(new Set(['scene']))
  expect(collectUpdates([local, row('x', { ...agent, userId: 'bob' })], local, 'start', 1)[0].undoId).toBeUndefined()
})

it('does not deliver late reads to a closed workspace', async () => {
  const notify = vi.fn()
  let finish!: (rows: RecordedEdit[]) => void
  const recent = vi.fn(() => new Promise<RecordedEdit[]>(resolve => { finish = resolve }))
  const stop = watchUpdates({ attach: async () => local, recent }, 1, notify)
  await vi.waitFor(() => expect(recent).toHaveBeenCalledOnce())
  stop()
  finish([local, row('remote')])
  await Promise.resolve()
  expect(notify).not.toHaveBeenCalled()
})
