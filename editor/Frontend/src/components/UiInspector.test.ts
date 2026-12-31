import { createApp, type App } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import UiInspector from './UiInspector.vue'
import { createDefaultDocument, createWidget } from '../ui-editor/document'
import { catalog } from '../ui-editor/catalog'
import {
  type UiButtonWidget,
  type UiImageWidget,
  type UiTextWidget,
  type UiWidget,
} from '../ui-editor/types'

const mounted: App[] = []

function mountInspector(widget: UiWidget | null = null) {
  const uiDocument = createDefaultDocument()
  const screen = uiDocument.screens[0]
  if (widget) screen.widgets.push(widget)
  const host = globalThis.document.createElement('div')
  globalThis.document.body.appendChild(host)
  const changed = vi.fn()
  const deleteScreen = vi.fn()
  const app = createApp(UiInspector, {
    document: uiDocument,
    screen,
    widget,
    onChanged: changed,
    onDeleteScreen: deleteScreen,
  })
  app.mount(host)
  mounted.push(app)
  return { host, document: uiDocument, screen, widget, changed, deleteScreen }
}

function field(host: HTMLElement, name: string): HTMLInputElement | HTMLSelectElement {
  const element = host.querySelector(`[data-field="${name}"]`)
  if (!(element instanceof HTMLInputElement) && !(element instanceof HTMLSelectElement)) {
    throw new Error(`missing field ${name}`)
  }
  return element
}

function button(host: HTMLElement, name: string): HTMLButtonElement {
  const element = host.querySelector(`[data-field="${name}"]`)
  if (!(element instanceof HTMLButtonElement)) throw new Error(`missing button ${name}`)
  return element
}

function change(element: HTMLInputElement | HTMLSelectElement, value: string): void {
  element.value = value
  element.dispatchEvent(new Event('change'))
}

afterEach(() => {
  for (const app of mounted.splice(0)) app.unmount()
  globalThis.document.body.innerHTML = ''
})

describe('UiInspector', () => {
  it('edits the widget name and rect, clamping out-of-range values', () => {
    const widget = createWidget('box')
    const { host, changed } = mountInspector(widget)
    change(field(host, 'name'), '新名字')
    expect(widget.name).toBe('新名字')
    expect(changed).toHaveBeenCalled()

    change(field(host, 'x'), '42')
    expect(widget.rect.x).toBe(42)
    change(field(host, 'w'), '0')
    expect(widget.rect.w).toBe(1)
    expect((field(host, 'w') as HTMLInputElement).value).toBe('1')
    change(field(host, 'x'), '999999')
    expect(widget.rect.x).toBe(16384)
    expect((field(host, 'x') as HTMLInputElement).value).toBe('16384')
  })

  it('clamps style numbers and rejects invalid colors', () => {
    const widget = createWidget('box')
    const { host, changed } = mountInspector(widget)
    change(field(host, 'style.borderWidth'), '1000')
    expect(widget.style.borderWidth).toBe(64)

    changed.mockClear()
    const color = field(host, 'style.background') as HTMLInputElement
    change(color, 'url(x)')
    expect(widget.style.background).toBe('#0a0e12')
    expect(color.value).toBe('#0a0e12')
    expect(changed).not.toHaveBeenCalled()

    change(color, '#ff0000')
    expect(widget.style.background).toBe('#ff0000')
    expect(changed).toHaveBeenCalled()

    const opacity = field(host, 'style.opacity') as HTMLInputElement
    change(opacity, '')
    expect(widget.style.opacity).toBe(0.72)
    expect(opacity.value).toBe('0.72')
  })

  it('preserves the alpha channel when the color picker changes a color', () => {
    const widget = createWidget('box')
    widget.style.background = '#11223380'
    const { host, changed } = mountInspector(widget)
    const picker = host.querySelector('input[type="color"]') as HTMLInputElement
    expect(picker).not.toBeNull()
    picker.value = '#ff0000'
    picker.dispatchEvent(new Event('change'))
    expect(widget.style.background).toBe('#ff000080')
    expect(changed).toHaveBeenCalled()
  })

  it('rejects image sources the validator would reject', () => {
    const image = createWidget('image') as UiImageWidget
    const { host, changed } = mountInspector(image)
    const src = field(host, 'src') as HTMLInputElement
    change(src, 'icon.png')
    expect(image.src).toBe('')
    expect(src.value).toBe('')
    expect(changed).not.toHaveBeenCalled()

    change(src, 'assets/../icon.png')
    expect(image.src).toBe('')
    expect(changed).not.toHaveBeenCalled()

    change(src, 'assets/ui/icon.png')
    expect(image.src).toBe('assets/ui/icon.png')
    expect(changed).toHaveBeenCalled()
  })

  it('edits text, slot binding, font weight, and alignment', () => {
    const text = createWidget('text') as UiTextWidget
    const { host, changed } = mountInspector(text)
    change(field(host, 'text'), '新的文本')
    expect(text.text).toBe('新的文本')
    change(field(host, 'bindSlot'), '目标')
    expect(text.bindSlot).toBe('目标')
    change(field(host, 'style.fontWeight'), '700')
    expect(text.style.fontWeight).toBe(700)
    change(field(host, 'style.textAlign'), 'center')
    expect(text.style.textAlign).toBe('center')
    expect(changed).toHaveBeenCalled()
  })

  it('selects every button action', () => {
    const button = createWidget('button') as UiButtonWidget
    const { host } = mountInspector(button)
    const select = field(host, 'action')
    for (const action of Object.keys(catalog.value.actions)) {
      change(select, action)
      expect(button.action).toBe(action)
    }
  })

  it('edits screen settings and resolution, and emits delete-screen', () => {
    const { host, document, screen, deleteScreen } = mountInspector(null)
    const visibleWhen = field(host, 'visibleWhen')
    for (const condition of Object.keys(catalog.value.visibleWhen)) {
      change(visibleWhen, condition)
      expect(screen.visibleWhen).toBe(condition)
    }
    change(field(host, 'screenName'), '主菜单')
    expect(screen.name).toBe('主菜单')
    change(field(host, 'resolutionWidth'), '1280')
    expect(document.resolution.width).toBe(1280)
    change(field(host, 'resolutionHeight'), '100')
    expect(document.resolution.height).toBe(320)
    button(host, 'delete-screen').click()
    expect(deleteScreen).toHaveBeenCalledTimes(1)
  })
})
