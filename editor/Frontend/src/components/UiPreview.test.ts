import { createApp, h, nextTick, reactive, ref, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'

vi.mock('../ui-editor/storage', () => ({ renderUi: vi.fn() }))

import UiPreview from './UiPreview.vue'
import { renderUi } from '../ui-editor/storage'
import { createDefaultDocument, createWidget } from '../ui-editor/document'
import type { UiTextWidget } from '../ui-editor/types'

const renderUiMock = renderUi as unknown as Mock
const mounted: App[] = []

async function flush(): Promise<void> {
  for (let index = 0; index < 5; index += 1) {
    await Promise.resolve()
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

function makeDocument() {
  const uiDocument = createDefaultDocument()
  const text = createWidget('text') as UiTextWidget
  text.bindSlot = '目标'
  text.text = '示例目标'
  uiDocument.screens[0].widgets.push(text)
  return uiDocument
}

function mountPreview(initialActive = true) {
  const uiDocument = reactive(makeDocument())
  const host = globalThis.document.createElement('div')
  globalThis.document.body.appendChild(host)
  const close = vi.fn()
  const active = ref(initialActive)
  const app = createApp({
    setup() {
      return () => h(UiPreview, {
        document: uiDocument,
        active: active.value,
        onClose: close,
      })
    },
  })
  app.mount(host)
  mounted.push(app)
  return { app, host, document: uiDocument, close, active }
}

beforeEach(() => {
  renderUiMock.mockReset()
  renderUiMock.mockResolvedValue({ html: '<html><body>preview</body></html>' })
})

afterEach(() => {
  for (const app of mounted.splice(0)) app.unmount()
  globalThis.document.body.innerHTML = ''
})

describe('UiPreview', () => {
  it('renders the generated html in an iframe', async () => {
    const { host } = mountPreview()
    await flush()
    expect(renderUiMock).toHaveBeenCalledWith(expect.any(Object), true)
    const frame = host.querySelector('iframe') as HTMLIFrameElement
    expect(frame).not.toBeNull()
    expect(frame.getAttribute('srcdoc') ?? frame.srcdoc).toBe(
      '<html><body>preview</body></html>',
    )
  })

  it('posts the initial preview state when the iframe loads', async () => {
    const { host } = mountPreview()
    await flush()
    const frame = host.querySelector('iframe') as HTMLIFrameElement
    const postMessage = vi.fn()
    Object.defineProperty(frame, 'contentWindow', {
      configurable: true,
      value: { postMessage },
    })
    frame.dispatchEvent(new Event('load'))
    expect(postMessage).toHaveBeenCalledWith({
      type: 'corona-ui-preview',
      ui: false,
      state: 'playing',
      hud: { 目标: '示例目标' },
    }, '*')
  })

  it('drops preview slot inputs when the binding disappears', async () => {
    const { host, document } = mountPreview()
    await flush()
    expect(host.querySelector('[data-preview-slot="目标"]')).not.toBeNull()
    const text = document.screens[0].widgets[0] as UiTextWidget
    delete text.bindSlot
    await new Promise((resolve) => setTimeout(resolve, 180))
    await flush()
    expect(host.querySelector('[data-preview-slot="目标"]')).toBeNull()
  })

  it('updates the toolbar from preview state messages without reposting', async () => {
    const { host } = mountPreview()
    await flush()
    const frame = host.querySelector('iframe') as HTMLIFrameElement
    const postMessage = vi.fn()
    Object.defineProperty(frame, 'contentWindow', {
      configurable: true,
      value: { postMessage },
    })
    window.dispatchEvent(new MessageEvent('message', {
      data: { type: 'corona-ui-preview-info', ui: true, state: 'won' },
    }))
    await nextTick()
    expect((host.querySelector('[data-preview="ui"]') as HTMLInputElement).checked).toBe(true)
    expect((host.querySelector('[data-preview="state"]') as HTMLSelectElement).value).toBe('won')
    expect(postMessage).not.toHaveBeenCalled()
  })

  it('ignores preview events while inactive and resumes when active', async () => {
    const { host, close, active } = mountPreview(false)
    await flush()
    window.dispatchEvent(new MessageEvent('message', {
      data: { type: 'corona-ui-preview-info', ui: true, state: 'won' },
    }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await nextTick()
    expect((host.querySelector('[data-preview="ui"]') as HTMLInputElement).checked).toBe(false)
    expect((host.querySelector('[data-preview="state"]') as HTMLSelectElement).value).toBe('playing')
    expect(close).not.toHaveBeenCalled()

    active.value = true
    await flush()
    window.dispatchEvent(new MessageEvent('message', {
      data: { type: 'corona-ui-preview-info', ui: true, state: 'won' },
    }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await nextTick()
    expect((host.querySelector('[data-preview="ui"]') as HTMLInputElement).checked).toBe(true)
    expect((host.querySelector('[data-preview="state"]') as HTMLSelectElement).value).toBe('won')
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('posts updated toolbar state when the user changes it', async () => {
    const { host } = mountPreview()
    await flush()
    const frame = host.querySelector('iframe') as HTMLIFrameElement
    const postMessage = vi.fn()
    Object.defineProperty(frame, 'contentWindow', {
      configurable: true,
      value: { postMessage },
    })

    const ui = host.querySelector('[data-preview="ui"]') as HTMLInputElement
    ui.checked = true
    ui.dispatchEvent(new Event('change'))
    expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: 'corona-ui-preview', ui: true,
    }), '*')

    postMessage.mockClear()
    const state = host.querySelector('[data-preview="state"]') as HTMLSelectElement
    state.value = 'lost'
    state.dispatchEvent(new Event('change'))
    expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({ state: 'lost' }), '*')

    postMessage.mockClear()
    const slot = host.querySelector('[data-preview-slot="目标"]') as HTMLInputElement
    slot.value = '新目标'
    slot.dispatchEvent(new Event('change'))
    expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({
      hud: { 目标: '新目标' },
    }), '*')
  })

  it('emits close', async () => {
    const { host, close } = mountPreview()
    await flush()
    ;(host.querySelector('[data-preview="close"]') as HTMLButtonElement).click()
    expect(close).toHaveBeenCalledTimes(1)
  })
})
