import { createApp } from 'vue'
import { expect, it, vi } from 'vitest'
import AssistantPanel from './AssistantPanel.vue'
import { builtin, modelAgent } from '../core/assistant'

const { rpc, run } = vi.hoisted(() => ({ rpc: vi.fn(), run: vi.fn() }))
vi.mock('../editorRpc', () => ({ request: rpc }))
vi.mock('../core/context', () => ({ useEditorContext: () => ({ value: { sceneId: 1, projectEpoch: 2 } }) }))
vi.mock('../core/agentContext', () => ({ useAgentContext: () => () => ({ sceneId: 1, projectEpoch: 2 }) }))
vi.mock('../core/agentTasks', () => ({ useAgentTasks: () => run }))
vi.mock('../core/operations', () => ({ mcpOnline: { value: false }, mcpState: {}, recordEdit: {} }))

it('polls the embedded model without MCP and only invokes review on click', async () => {
  vi.useFakeTimers()
  const base = { agents: [builtin, modelAgent], presence: {}, summary: {}, mcp: false,
    modelConfig: { model: 'local', host: 'localhost' } }
  const question = { id: 'q', role: 'user', text: '隐藏', agent: modelAgent, time: 1 }
  const task = { id: 'assistant-model-q', projectEpoch: 2, sceneId: 1, commands: [{ kind: 'actor.set' }] }
  rpc.mockResolvedValueOnce('session')
    .mockResolvedValueOnce({ ...base, revision: 0, messages: [] })
    .mockResolvedValueOnce({ ...base, revision: 1, running: { id: 'q' }, messages: [{ ...question, status: 'pending' }] })
    .mockResolvedValueOnce({ ...base, revision: 2, running: null, suggestion: { message: 'a', task },
      messages: [question, { ...question, id: 'a', role: 'assistant', text: '请确认' }] })
    .mockResolvedValueOnce({ ...base, revision: 2, suggestion: null })
  run.mockResolvedValue({ status: 'applied' })
  const app = createApp(AssistantPanel, { scene: 1, hint: '', fault: '', initial: '' })
  const el = document.createElement('div')
  app.mount(el)
  try {
    await vi.advanceTimersByTimeAsync(0)
    const select = el.querySelector('select')!
    select.value = modelAgent
    select.dispatchEvent(new Event('change'))
    await vi.advanceTimersByTimeAsync(0)
    const input = el.querySelector('textarea')!
    input.value = question.text
    input.dispatchEvent(new Event('input'))
    await vi.advanceTimersByTimeAsync(0)
    el.querySelector<HTMLButtonElement>('.btn--primary')!.click()
    await vi.advanceTimersByTimeAsync(0)
    expect(rpc).toHaveBeenLastCalledWith('editor.chat', expect.objectContaining({
      agent: modelAgent, model: 'local', action: 'send', answer: undefined,
    }))
    expect(el.textContent).toContain('取消请求')
    await vi.advanceTimersByTimeAsync(1500)
    expect(run).not.toHaveBeenCalled()
    el.querySelector<HTMLButtonElement>('article .btn--primary')!.click()
    await vi.advanceTimersByTimeAsync(0)
    expect(run).toHaveBeenCalledWith(task)
    expect(el.textContent).not.toContain('预览 1 项修改')
  } finally {
    app.unmount()
    vi.useRealTimers()
  }
})
