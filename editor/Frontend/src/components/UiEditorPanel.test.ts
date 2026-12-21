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
  const instance = app.mount(host) as unknown as {
    saveNow?: () => Promise<boolean>
  } | null
  mounted.push(app)
  return { host, app, instance, dirtyEvents }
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

  it('saves again when the document changes while a save is in flight', async () => {
    let resolveFirst: (value: UiSaveResult) => void = () => {}
    let resolveSecond: (value: UiSaveResult) => void = () => {}
    const first = new Promise<UiSaveResult>((resolve) => {
      resolveFirst = resolve
    })
    const second = new Promise<UiSaveResult>((resolve) => {
      resolveSecond = resolve
    })
    saveMock.mockReturnValueOnce(first).mockReturnValueOnce(second)
    const { host, dirtyEvents } = mountPanel()
    await flush()
    click(host, '[data-action="add-box"]')
    await flush()
    click(host, '[data-action="save"]')
    await flush()
    expect(saveMock).toHaveBeenCalledTimes(1)

    click(host, '[data-action="add-box"]')
    await flush()
    resolveFirst({ saved: true, sha256: 'one' })
    await flush()
    expect(saveMock).toHaveBeenCalledTimes(2)
    expect((saveMock.mock.calls[1][0] as UiDocument).screens[0].widgets).toHaveLength(2)
    expect(dirtyEvents.at(-1)).toBe(true)

    resolveSecond({ saved: true, sha256: 'two' })
    await flush()
    expect(dirtyEvents.at(-1)).toBe(false)
  })

  it('saves the reverted content if the user undoes during a save', async () => {
    let resolveFirst: (value: UiSaveResult) => void = () => {}
    let resolveSecond: (value: UiSaveResult) => void = () => {}
    const first = new Promise<UiSaveResult>((resolve) => {
      resolveFirst = resolve
    })
    const second = new Promise<UiSaveResult>((resolve) => {
      resolveSecond = resolve
    })
    saveMock.mockReturnValueOnce(first).mockReturnValueOnce(second)
    const { host, dirtyEvents } = mountPanel()
    await flush()
    click(host, '[data-action="add-box"]')
    await flush()
    click(host, '[data-action="save"]')
    await flush()
    click(host, '[data-action="undo"]')
    await flush()

    resolveFirst({ saved: true, sha256: 'one' })
    await flush()
    expect(saveMock).toHaveBeenCalledTimes(2)
    expect((saveMock.mock.calls[1][0] as UiDocument).screens[0].widgets).toHaveLength(0)
    expect(dirtyEvents.at(-1)).toBe(true)

    resolveSecond({ saved: true, sha256: 'two' })
    await flush()
    expect(dirtyEvents.at(-1)).toBe(false)
  })

  it('allows saving a clean document whose generated page is stale', async () => {
    const document = createDefaultDocument()
    loadMock.mockResolvedValue({
      ...MISSING_LOAD,
      document,
      exists: true,
      page_stale: true,
    })
    const { host } = mountPanel()
    await flush()
    const saveButton = host.querySelector('[data-action="save"]') as HTMLButtonElement
    expect(saveButton.disabled).toBe(false)
    click(host, '[data-action="save"]')
    await flush()
    expect(saveMock).toHaveBeenCalledTimes(1)
  })

  it('allows saving a default document over an unmanaged page', async () => {
    loadMock.mockResolvedValue({ ...MISSING_LOAD, unmanaged: true })
    const { host } = mountPanel()
    await flush()
    const saveButton = host.querySelector('[data-action="save"]') as HTMLButtonElement
    expect(saveButton.disabled).toBe(false)
    click(host, '[data-action="save"]')
    await flush()
    expect(saveMock).toHaveBeenCalledTimes(1)
  })

  it('does not block the project save path when the UI document failed to load', async () => {
    loadMock.mockRejectedValue(new Error('ui.json is corrupt'))
    const { host, instance } = mountPanel()
    await flush()
    expect(host.textContent).toContain('ui.json is corrupt')
    await expect(instance?.saveNow?.()).resolves.toBe(true)
    expect(saveMock).not.toHaveBeenCalled()
  })

  it('refuses to duplicate a widget past the per-screen limit', async () => {
    const document = createDefaultDocument()
    const screen = document.screens[0]
    screen.widgets = Array.from({ length: 200 }, (_, index) => {
      const widget = createWidget('box')
      widget.id = `w-${index}`
      widget.name = `w-${index}`
      return widget
    })
    loadMock.mockResolvedValue({ ...MISSING_LOAD, document, exists: true })
    const { host } = mountPanel()
    await flush()
    click(host, '[data-layer-id="w-0"]')
    await flush()
    click(host, '[data-action="duplicate"]')
    await flush()
    expect(host.querySelectorAll('[data-layer-id]')).toHaveLength(200)
    expect(host.querySelector('.ui-editor-panel__banner')?.textContent).toContain('200')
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
