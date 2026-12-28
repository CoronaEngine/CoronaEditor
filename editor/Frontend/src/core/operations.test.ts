import { afterEach, expect, it, vi } from 'vitest'
import { openJournal } from './operations'

afterEach(() => { vi.unstubAllGlobals() })

it('does not bypass project coordination when the server returns no session', async () => {
  vi.stubGlobal('__mockEditorRequest', async () => null)
  const write = vi.fn()
  await expect(openJournal(1).withActor({ documentId: 1, objectId: 2 }, write)).rejects.toThrow('协调')
  expect(write).not.toHaveBeenCalled()
})

it('requests filtered history using the runtime-issued project session', async () => {
  const rpc = vi.fn((method: string, _payload: unknown) =>
    method === 'editor.session' ? 'current-session' : [])
  vi.stubGlobal('__mockEditorRequest', rpc)
  const journal = openJournal(7)
  await journal.recent({ userId: 'alice', agentId: 'agent-1' })
  expect(rpc).toHaveBeenLastCalledWith('editor.recent', {
    session: 'current-session', userId: 'alice', agentId: 'agent-1',
  })
  expect(await openJournal(null).recent()).toEqual([])
  expect(rpc).toHaveBeenCalledTimes(2)
})

it('captures the original value and serializes large handles before the session resolves', async () => {
  const rpc = vi.fn((method: string, _payload: unknown) => method === 'editor.session' ? 'session' : true)
  vi.stubGlobal('__mockEditorRequest', rpc)
  const journal = openJournal(1)
  const next = { volume: 0.5, handle: 9007199254740993n }
  journal({ domain: 'scene', action: 'audio.play', target: { documentId: 1 }, after: next })
  next.volume = 1
  await vi.waitFor(() => expect(rpc).toHaveBeenCalledWith('editor.record', expect.objectContaining({
    edits: [expect.objectContaining({ after: { volume: 0.5, handle: '9007199254740993' } })],
  })))
})
