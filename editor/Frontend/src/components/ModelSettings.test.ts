import { createApp } from 'vue'
import { it, expect, vi } from 'vitest'
import ModelSettings from './ModelSettings.vue'

const rpc = vi.hoisted(() => vi.fn())
vi.mock('../editorRpc', () => ({ request: rpc }))

it('tests an unsaved draft and drops the old key when moving to another service', async () => {
  vi.useFakeTimers()
  const initial = { model: 'test', endpoint: 'https://example.org/v1/chat/completions',
    host: 'example.org', keySource: 'saved' as const, persistentKey: true, saved: true }
  const saved = vi.fn()
  const app = createApp(ModelSettings, { initial, session: 'session', onSaved: saved })
  const el = document.createElement('div')
  app.mount(el)
  try {
    const input = el.querySelector<HTMLInputElement>('input[type=url]')!
    input.value = 'https://new.example/v1'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(0)
    expect(el.textContent).toContain('旧密钥不会')
    rpc.mockResolvedValueOnce({ id: 'probe' }).mockResolvedValueOnce({ ok: true, message: '连接成功' })
    el.querySelector<HTMLButtonElement>('.actions button')!.click()
    await vi.advanceTimersByTimeAsync(450)
    expect(rpc).toHaveBeenCalledWith('editor.chat', expect.objectContaining({
      operation: 'test', endpoint: input.value, keepKey: false, apiKey: '',
    }))
    expect(el.textContent).toContain('连接成功')
    expect(saved).not.toHaveBeenCalled()
    const key = el.querySelector<HTMLInputElement>('input[type=password]')!
    key.value = 'new-secret'
    key.dispatchEvent(new Event('input', { bubbles: true }))
    rpc.mockResolvedValueOnce({ ...initial, endpoint: input.value })
    el.querySelector('form')!.dispatchEvent(new Event('submit'))
    await vi.advanceTimersByTimeAsync(0)
    expect(rpc).toHaveBeenLastCalledWith('editor.chat', expect.objectContaining({
      operation: 'save', apiKey: 'new-secret', keepKey: false,
    }))
    expect(saved).toHaveBeenCalledOnce()
  } finally {
    app.unmount()
    vi.useRealTimers()
  }
})
