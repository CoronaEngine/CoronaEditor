import { expect, it, vi } from 'vitest'
import { commitDocuments, type PreparedDocument } from './documentCommit'

function draft(method: 'ui.save' | 'blueprint.save'): PreparedDocument {
  return { edit: { method, revision: 'base', ...(method === 'blueprint.save' ? { id: 'bp' } : {}) }, lock: vi.fn(), release: vi.fn(), accept: vi.fn() }
}

it('submits one versioned transaction and accepts both results together', async () => {
  const drafts = [draft('blueprint.save'), draft('ui.save')]
  const results = [{ revision: 'b', updated_at: 1, id: 'bp' }, { saved: true, revision: 'u' }]
  const send = vi.fn(async () => ({ transactionId: 'tx', results }))
  expect(await commitDocuments(drafts, send)).toBe('tx')
  expect(send).toHaveBeenCalledWith(drafts.map(d => d.edit))
  drafts.forEach((d, i) => {
    expect(d.accept).toHaveBeenCalledWith(results[i])
    expect(d.release).toHaveBeenCalledOnce()
  })
})

it('keeps both drafts after a conflict or an incomplete response', async () => {
  const drafts = [draft('blueprint.save'), draft('ui.save')]
  await expect(commitDocuments(drafts, async () => { throw Error('CONFLICT') })).rejects.toThrow('CONFLICT')
  await expect(commitDocuments(drafts, async () => ({ transactionId: 'tx', results: [{ revision: 'a' }] }))).rejects.toThrow()
  for (const d of drafts) {
    expect(d.accept).not.toHaveBeenCalled()
    expect(d.release).toHaveBeenCalledTimes(2)
  }
})
