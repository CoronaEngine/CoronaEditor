import { createApp, h, nextTick, type App } from 'vue'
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

import ConflictDialog from './ConflictDialog.vue'
import { provideConflicts } from '../core/conflicts'
import UiEditorPanel from './UiEditorPanel.vue'
import { catalog } from '../ui-editor/catalog'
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
    refresh: () => Promise<void>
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
  it('uses live catalog defaults, labels and constraints for the same widget', async () => {
    const original = catalog.value
    const schema = structuredClone(original)
    schema.widgets.text.defaults.name = '动态文本'
    schema.widgets.text.defaults.rect.w = 420
    schema.styles.fontSize = { kind: 'number', label: '字号', min: 6, max: 42,
      step: 1, unit: 'px', css: 'font-size' }
    loadMock.mockResolvedValueOnce({ ...MISSING_LOAD, schema })
    try {
      const { host } = mountPanel()
      await flush()
      expect(host.querySelector('[data-action="add-text"]')?.textContent).toBe('动态文本')
      click(host, '[data-action="add-text"]')
      await nextTick()
      type(host, '[data-field="style.fontSize"]', '100')
      click(host, '[data-action="save"]')
      await flush()
      const widget = saveMock.mock.calls[0][0].screens[0].widgets[0]
      expect(widget.rect.w).toBe(420)
      expect(widget.style.fontSize).toBe(42)
      expect(schema.widgets.text.defaults.rect.x).toBe(0)
    } finally {
      catalog.value = original
    }
  })

  it('refreshes clean documents and preserves edits made while the external read is pending', async () => {
    const { instance, host } = mountPanel()
    await flush()
    const remote = createDefaultDocument()
    remote.screens[0].widgets.push(createWidget('button'))
    loadMock.mockResolvedValueOnce({ ...MISSING_LOAD, document: remote, revision: 'v2' })
    await instance!.refresh()
    await nextTick()
    expect(host.querySelectorAll('[data-layer-id]')).toHaveLength(1)
    const read = instance!.refresh()
    click(host, '[data-action="add-box"]')
    await read
    await nextTick()
    expect(host.querySelectorAll('[data-layer-id]')).toHaveLength(2)
    await instance!.refresh()
    expect(loadMock).toHaveBeenCalledTimes(3)
  })

  it('does not refresh over an in-flight save', async () => {
    const { instance, host } = mountPanel()
    await flush()
    click(host, '[data-action="add-box"]')
    const saving = instance!.saveNow!()
    await instance!.refresh()
    await saving
    expect(loadMock).toHaveBeenCalledOnce()
    expect(host.querySelectorAll('[data-layer-id]')).toHaveLength(1)
  })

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

it('retries a stale UI save with the remote revision and keeps both independent edits', async () => {
  const base = createDefaultDocument()
  const remote = structuredClone(base)
  remote.screens[0].name = 'Remote'
  loadMock.mockResolvedValueOnce({ ...MISSING_LOAD, document: base, revision: 'v1', session: 's' })
  saveMock.mockResolvedValueOnce({
    saved: false, reason: 'document_modified', revision: 'v2', document: remote,
  })
  const { host, instance } = mountPanel()
  await flush()
  click(host, '[data-action="add-box"]')
  expect(await instance!.saveNow!()).toBe(true)
  expect(saveMock).toHaveBeenCalledTimes(2)
  const [doc, , version] = saveMock.mock.calls[1]
  expect(version).toEqual({ session: 's', revision: 'v2' })
  expect(doc.screens[0].name).toBe('Remote')
  expect(doc.screens[0].widgets).toHaveLength(1)
})

it('preserves the draft when a deletion conflict is cancelled', async () => {
  loadMock.mockResolvedValueOnce({ ...MISSING_LOAD, document: createDefaultDocument(), revision: 'v1' })
  saveMock.mockResolvedValueOnce({
    saved: false, reason: 'document_modified', revision: 'v2', document: null,
  })
  vi.spyOn(window, 'confirm').mockReturnValue(false)
  const { host, instance } = mountPanel()
  await flush()
  click(host, '[data-action="add-box"]')
  expect(await instance!.saveNow!()).toBe(false)
  expect(saveMock).toHaveBeenCalledTimes(1)
  expect(host.querySelectorAll('[data-layer-id]')).toHaveLength(1)
})

it('shows conflicting values and merges only the remote field selected in the dialog', async () => {
  const base = createDefaultDocument()
  const remote = structuredClone(base)
  remote.screens[0].name = '远端名称'
  loadMock.mockResolvedValueOnce({ ...MISSING_LOAD, document: base, revision: 'v1' })
  saveMock.mockResolvedValueOnce({
    saved: false, reason: 'document_modified', revision: 'v2', document: remote,
  })
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp({
    setup() {
      const { active, choose } = provideConflicts()
      return () => [
        h(UiEditorPanel, { projectOpen: true, projectEpoch: 1, active: true }),
        active.value && h(ConflictDialog, { conflict: active.value, onChoose: choose }),
      ]
    },
  })
  mounted.push(app)
  app.mount(host)
  await flush()
  type(host, '[data-field="screenName"]', '我的名称')
  click(host, '[data-action="add-box"]')
  await flush()
  click(host, '[data-action="save"]')
  await flush()
  const dialog = host.querySelector('dialog')!
  expect(dialog.textContent).toContain('我的名称')
  expect(dialog.textContent).toContain('远端名称')
  Array.from(dialog.querySelectorAll('button')).find(b => b.textContent === '采用最新值')!.click()
  await flush()
  expect(saveMock).toHaveBeenCalledTimes(2)
  const [doc, , version] = saveMock.mock.calls[1]
  expect(doc.screens[0].name).toBe('远端名称')
  expect(doc.screens[0].widgets).toHaveLength(1)
  expect(version.revision).toBe('v2')
  expect(host.querySelector('dialog')).toBeNull()
})
