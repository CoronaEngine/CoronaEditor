import { createApp, nextTick, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'

vi.mock('../ui-editor/storage', () => ({
  loadUi: vi.fn(),
  saveUi: vi.fn(),
  renderUi: vi.fn(),
}))

vi.mock('./UiCanvas.vue', () => ({
  default: {
    name: 'UiCanvasStub',
    props: ['document', 'screen', 'selectedId', 'projectUrl', 'scale'],
    emits: ['select', 'rectCommit'],
    template: '<div class="ui-canvas-stub"></div>',
  },
}))

vi.mock('./UiPreview.vue', () => ({
  default: {
    name: 'UiPreviewStub',
    props: ['document'],
    emits: ['close'],
    template: '<div class="ui-preview-stub"></div>',
  },
}))

import UiEditorPanel from './UiEditorPanel.vue'
import { loadUi, saveUi } from '../ui-editor/storage'
import { createDefaultDocument, createScreen, createWidget } from '../ui-editor/document'
import type { UiDocument, UiSaveResult } from '../ui-editor/types'

const loadMock = loadUi as unknown as Mock
const saveMock = saveUi as unknown as Mock
const mounted: App[] = []

const MISSING_LOAD = {
  document: null,
  exists: false,
  unmanaged: false,
  page_stale: false,
  project_url: 'file:///D:/project/',
}

async function flush(): Promise<void> {
  for (let index = 0; index < 5; index += 1) {
    await Promise.resolve()
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

function mountPanel(options: {
  active?: boolean
  projectOpen?: boolean
  projectEpoch?: number
} = {}) {
  const host = globalThis.document.createElement('div')
  globalThis.document.body.appendChild(host)
  const dirtyEvents: boolean[] = []
  const app = createApp(UiEditorPanel, {
    projectOpen: options.projectOpen ?? true,
    projectEpoch: options.projectEpoch ?? 1,
    active: options.active ?? true,
    disabled: false,
    onDirty: (value: boolean) => dirtyEvents.push(value),
  })
  app.mount(host)
  mounted.push(app)
  return { host, app, dirtyEvents }
}

function click(host: HTMLElement, selector: string): void {
  const element = host.querySelector(selector)
  if (!(element instanceof HTMLElement)) throw new Error(`missing ${selector}`)
  element.click()
}

function type(host: HTMLElement, selector: string, value: string): void {
  const element = host.querySelector(selector)
  if (!(element instanceof HTMLInputElement) && !(element instanceof HTMLSelectElement)) {
    throw new Error(`missing field ${selector}`)
  }
  element.value = value
  element.dispatchEvent(new Event('change'))
}

beforeEach(() => {
  loadMock.mockReset()
  saveMock.mockReset()
  loadMock.mockResolvedValue({ ...MISSING_LOAD })
  saveMock.mockResolvedValue({ saved: true, sha256: 'ok' })
})

afterEach(() => {
  for (const app of mounted.splice(0)) app.unmount()
  globalThis.document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('UiEditorPanel', () => {
  it('loads the default document, adds a box, and saves it', async () => {
    const { host, dirtyEvents } = mountPanel()
    await flush()
    expect(loadMock).toHaveBeenCalledTimes(1)

    click(host, '[data-action="add-box"]')
    await flush()
    expect(host.querySelectorAll('[data-layer-id]')).toHaveLength(1)
    expect(dirtyEvents.at(-1)).toBe(true)

    click(host, '[data-action="save"]')
    await flush()
    expect(saveMock).toHaveBeenCalledTimes(1)
    const saved = saveMock.mock.calls[0][0] as UiDocument
    expect(saved.screens[0].widgets).toHaveLength(1)
    expect(saved.screens[0].widgets[0].type).toBe('box')
    expect(dirtyEvents.at(-1)).toBe(false)
  })

  it('loads saved screens and clears widget selection when switching screens', async () => {
    const saved = createDefaultDocument()
    saved.screens[0].id = 's-one'
    saved.screens[0].name = '一'
    const box = createWidget('box')
    box.id = 'w-one'
    box.name = 'box'
    saved.screens[0].widgets.push(box)
    const second = createScreen('二')
    second.id = 's-two'
    const text = createWidget('text')
    text.id = 'w-two'
    second.widgets.push(text)
    saved.screens.push(second)
    loadMock.mockResolvedValue({
      ...MISSING_LOAD,
      document: saved,
      exists: true,
    })

    const { host } = mountPanel()
    await flush()
    click(host, '[data-layer-id="w-one"]')
    await flush()
    expect(
      host.querySelector('[data-layer-id="w-one"]')?.classList.contains('is-active'),
    ).toBe(true)

    click(host, '[data-screen-id="s-two"]')
    await flush()
    expect(host.querySelector('[data-layer-id="w-two"]')).not.toBeNull()
    expect(host.querySelector('[data-layer-id="w-one"]')).toBeNull()
    expect(host.querySelector('[data-layer-id].is-active')).toBeNull()

    click(host, '[data-screen-id="s-one"]')
    await flush()
    expect(
      host.querySelector('[data-layer-id="w-one"]')?.classList.contains('is-active'),
    ).toBe(false)
  })

  it('retries with overwrite after confirming a modified page', async () => {
    saveMock
      .mockResolvedValueOnce({ saved: false, requires_overwrite: true, reason: 'page_modified' })
      .mockResolvedValueOnce({ saved: true, sha256: 'ok' })
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const { host, dirtyEvents } = mountPanel()
    await flush()
    click(host, '[data-action="add-box"]')
    await flush()
    click(host, '[data-action="save"]')
    await flush()
    expect(confirm).toHaveBeenCalled()
    expect(saveMock).toHaveBeenCalledTimes(2)
    expect(saveMock.mock.calls[1][1]).toBe(true)
    expect(dirtyEvents.at(-1)).toBe(false)
  })

  it('stays dirty when the overwrite confirmation is cancelled', async () => {
    saveMock.mockResolvedValueOnce({
      saved: false, requires_overwrite: true, reason: 'page_modified',
    })
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    const { host, dirtyEvents } = mountPanel()
    await flush()
    click(host, '[data-action="add-box"]')
    await flush()
    click(host, '[data-action="save"]')
    await flush()
    expect(saveMock).toHaveBeenCalledTimes(1)
    expect(dirtyEvents.at(-1)).toBe(true)
  })

  it('keeps the document dirty when it changes while a save is in flight', async () => {
    let resolveSave: (value: UiSaveResult) => void = () => {}
    const pending = new Promise<UiSaveResult>((resolve) => {
      resolveSave = resolve
    })
    saveMock.mockReturnValueOnce(pending)
    const { host, dirtyEvents } = mountPanel()
    await flush()
    click(host, '[data-action="add-box"]')
    await flush()
    click(host, '[data-action="save"]')
    await flush()
    expect(saveMock).toHaveBeenCalledTimes(1)

    click(host, '[data-action="add-box"]')
    await flush()
    resolveSave({ saved: true, sha256: 'ok' })
    await flush()
    expect(dirtyEvents.at(-1)).toBe(true)
    expect(host.querySelectorAll('[data-layer-id]')).toHaveLength(2)
  })

  it('undoes and redoes edits and clears a vanished selection', async () => {
    const { host } = mountPanel()
    await flush()
    click(host, '[data-action="add-box"]')
    await flush()
    type(host, '[data-field="name"]', '改名')
    await flush()
    expect((host.querySelector('[data-field="name"]') as HTMLInputElement).value).toBe('改名')

    click(host, '[data-action="undo"]')
    await flush()
    expect((host.querySelector('[data-field="name"]') as HTMLInputElement).value).toBe('面板')
    expect(host.querySelectorAll('[data-layer-id]')).toHaveLength(1)

    click(host, '[data-action="undo"]')
    await flush()
    expect(host.querySelectorAll('[data-layer-id]')).toHaveLength(0)
    expect(host.querySelector('[data-field="name"]')).toBeNull()

    click(host, '[data-action="redo"]')
    await flush()
    expect(host.querySelectorAll('[data-layer-id]')).toHaveLength(1)
  })

  it('deletes the selected widget with the Delete key', async () => {
    const { host } = mountPanel()
    await flush()
    click(host, '[data-action="add-box"]')
    await flush()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete' }))
    await flush()
    expect(host.querySelectorAll('[data-layer-id]')).toHaveLength(0)
  })

  it('shows a warning for an unmanaged page', async () => {
    loadMock.mockResolvedValue({ ...MISSING_LOAD, unmanaged: true })
    const { host } = mountPanel()
    await flush()
    expect(host.textContent).toContain('覆盖')
  })
})
