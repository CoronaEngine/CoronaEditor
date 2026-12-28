import { afterEach, expect, it, vi } from 'vitest'
import { createDefaultDocument, createWidget } from '../ui-editor/document'
import { createApp } from 'vue'
import { bindJournal, recordEdit } from './operations'
import { createSceneHistory } from './sceneHistory'
import { provideAgentTasks, planDocuments, type DocumentCommand } from './agentTasks'

afterEach(() => vi.unstubAllGlobals())

function setup() {
  const document = createDefaultDocument()
  const screen = document.screens[0]
  const button = createWidget('button')
  screen.widgets.push(button)
  const rpc = vi.fn((method: string) => method === 'ui.load'
    ? { revision: 'u1', document } : { id: 'bp', revision: 'b1', name: 'Start', variables: [],
      graph: { nodes: [{ id: 'n', position: { x: 1, y: 2 } }], edges: [] } })
  vi.stubGlobal('__mockEditorRequest', rpc)
  const commands: DocumentCommand[] = [
    { kind: 'ui.text', screenId: screen.id, widgetId: button.id, expected: button.text, value: 'Play' },
    { kind: 'blueprint.rename', id: 'bp', expected: 'Start', value: 'Begin' },
    { kind: 'blueprint.move', id: 'bp', nodeId: 'n', expected: { x: 1, y: 2 }, value: { x: 5, y: 10 } },
  ]
  return { commands, rpc, button }
}

it('previews and groups changes by versioned document without touching originals', async () => {
  const { commands, rpc, button } = setup()
  const plan = await planDocuments(1, commands)
  expect(rpc).toHaveBeenCalledTimes(2)
  expect(plan.fields).toHaveLength(3)
  expect(plan.edits).toHaveLength(2)
  expect(plan.edits[0]).toMatchObject({ method: 'ui.save', revision: 'u1',
    document: { screens: [{ widgets: [{ text: 'Play' }] }] } })
  expect(plan.edits[1]).toMatchObject({ method: 'blueprint.save', revision: 'b1', name: 'Begin',
    graph: { nodes: [{ position: { x: 5, y: 10 } }] } })
  expect(button.text).not.toBe('Play')
})

it('rejects stale inputs, duplicate targets, invalid commands and stale scripts before saving', async () => {
  const { commands, rpc } = setup()
  await expect(planDocuments(1, [{ ...commands[0], expected: 'stale' } as DocumentCommand])).rejects.toThrow()
  await expect(planDocuments(1, [commands[0], commands[0]])).rejects.toThrow()
  await expect(planDocuments(1, [{ kind: 'editor.undo' } as unknown as DocumentCommand])).rejects.toThrow()
  rpc.mockReturnValueOnce({ id: 'bp', source_stale: true, revision: 'b1' } as never)
  await expect(planDocuments(1, [commands[1]])).rejects.toThrow()
  expect(rpc.mock.calls.every(([method]) => ['blueprint.get', 'ui.load'].includes(method))).toBe(true)
})

it('executes one approved multi-document task, guards local edits and reports a host conflict', async () => {
  const { commands } = setup()
  let clean = true
  const applied = vi.fn()
  const review = vi.fn(async () => 'local' as const)
  const saved = vi.spyOn(recordEdit, 'commit').mockResolvedValueOnce({
    transactionId: 'combined',
    results: [{ revision: 'u2', saved: true }, { revision: 'b2', id: 'bp', updated_at: 12 }],
  }).mockRejectedValueOnce(Object.assign(Error('stale'), { code: 'CONFLICT' }))
  let runner!: ReturnType<typeof provideAgentTasks>
  const app = createApp({ setup() {
    runner = provideAgentTasks({ review, applied, ready: () => clean, history: createSceneHistory() })
    return () => null
  } })
  app.mount(document.createElement('div'))
  try {
    const task = { id: 'transaction', projectEpoch: 1, sceneId: 1, commands }
    expect(await runner.run(task)).toMatchObject({ status: 'applied', transactionId: 'combined' })
    expect(saved).toHaveBeenCalledOnce()
    expect(saved.mock.calls[0][0]).toHaveLength(2)
    expect(applied).toHaveBeenCalledWith(new Set(['ui', 'blueprint']), 'combined')
    expect((await runner.run({ ...task, id: 'stale' })).status).toBe('conflict')
    expect(applied).toHaveBeenCalledOnce()
    review.mockImplementationOnce(async () => { clean = false; return 'local' as const })
    expect((await runner.run({ ...task, id: 'dirty' })).status).toBe('rejected')
    expect(saved).toHaveBeenCalledTimes(2)
    clean = true
    review.mockImplementationOnce(async () => { bindJournal(null); return 'local' as const })
    expect((await runner.run({ ...task, id: 'closed' })).status).toBe('conflict')
    expect(saved).toHaveBeenCalledTimes(2)
  } finally {
    app.unmount()
    saved.mockRestore()
  }
})


it('reviews every actor field, submits once, and keeps group undo retryable on conflict', async () => {
  const { reflection, ReflectionClient } = await import('../reflection')
  const schema = (await import('../dev/reflection.fixture.json')).default
  const client = new ReflectionClient(async (op, params) => {
    if (op === 'describe') return schema
    if (op === 'get') {
      const { actor } = params.target as { actor: number }
      if (params.name === 'guid') return 'g' + actor
      if (params.name === 'visible') return true
      if (params.name === 'transform') return { position: [0, 0, 0], scale: [1, 1, 1] }
    }
    throw Error('unexpected native write')
  })
  const bind = vi.spyOn(reflection, 'bind').mockImplementation(() => client.bind())
  let blocked = true
  const rpc = vi.fn((method: string) => {
    if (method === 'editor.session') return { token: 'active', mcp: true, mixedCommit: true }
    if (method === 'blueprint.get') return { id: 'bp', revision: 'b1', name: 'Start', variables: [], graph: { nodes: [], edges: [] } }
    if (method === 'editor.commit') return { transactionId: 'mixed', sceneCount: 1,
      results: [{ revision: 'b2', id: 'bp', updated_at: 12 }] }
    if (method === 'editor.scene_history' && blocked) throw Object.assign(Error('occupied'), { code: 'CONFLICT' })
    return { transactionId: 'group', queued: true, count: 3 }
  })
  vi.stubGlobal('__mockEditorRequest', rpc)
  bindJournal(1)
  try {
    const { executeTask } = await import('./agentTasks')
    const history = createSceneHistory()
    const host = { history, ready: () => true, applied: vi.fn(), review: vi.fn(async () => 'local' as const) }
    const task = { id: 'multi', sceneId: 1, projectEpoch: 2, commands: [
      { kind: 'actor.set', actor: 1, guid: 'g1', property: 'transform.position.0', expected: 0, value: 2 },
      { kind: 'actor.set', actor: 1, guid: 'g1', property: 'transform.scale.1', expected: 1, value: 3 },
      { kind: 'actor.set', actor: 2, guid: 'g2', property: 'visible', expected: true, value: false },
    ] } satisfies import('./agentTasks').AgentTask
    const [first] = task.commands
    await expect(executeTask({ ...task, commands: [first, first] }, host)).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' })
    expect(host.review).not.toHaveBeenCalled()
    await expect(executeTask({ ...task, commands: [first,
      { kind: 'blueprint.rename', id: 'bp', expected: 'Start', value: 'Next' }] }, host))
      .resolves.toMatchObject({ status: 'applied', transactionId: 'mixed' })
    expect(host.review).toHaveBeenCalledTimes(1)
    expect(rpc).toHaveBeenCalledWith('editor.commit', expect.objectContaining({
      session: 'active', scene: 1, taskId: 'multi', commands: [first],
      edits: [expect.objectContaining({ method: 'blueprint.save', revision: 'b1' })],
    }))
    expect(history.undoLabel).toBeUndefined()
    expect((await executeTask(task, host)).transactionId).toBe('group')
    expect(host.review).toHaveBeenCalledWith(expect.objectContaining({ fields: expect.arrayContaining([
      expect.objectContaining({ path: ['Actor #2', '可见性'] }),
    ]) }))
    expect(rpc).toHaveBeenCalledWith('editor.scene_commit', {
      commands: task.commands, taskId: 'multi', session: 'active', scene: 1,
    })
    await expect(history.apply(false)).rejects.toThrow('occupied')
    expect(history.undoLabel).toContain('3 项')
    blocked = false
    expect(await history.apply(false)).toBe(true)
    expect(history.undoLabel).toBeUndefined()
    expect(await history.apply(true)).toBe(true)
    expect(rpc).toHaveBeenLastCalledWith('editor.scene_history', {
      session: 'active', scene: 1, transactionId: 'group', redo: true,
    })
  } finally {
    bindJournal(null)
    bind.mockRestore()
  }
})
