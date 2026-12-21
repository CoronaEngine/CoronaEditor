import { describe, expect, it } from 'vitest'
import {
  createDefaultDocument,
  createScreen,
  createWidget,
  duplicateWidget,
  findScreen,
  findWidget,
  moveWidgetLayer,
  removeWidget,
  widgetLimitMessage,
} from './document'
import type { UiButtonWidget, UiTextWidget } from './types'

describe('UI document defaults', () => {
  it('creates the default HUD document', () => {
    const document = createDefaultDocument()
    expect(document.format).toBe('corona.ui/1')
    expect(document.resolution).toEqual({ width: 1920, height: 1080 })
    expect(document.screens).toHaveLength(1)
    expect(document.screens[0].name).toBe('HUD')
    expect(document.screens[0].visibleWhen).toBe('always')
    expect(document.screens[0].id).toMatch(/^s-[A-Za-z0-9_-]+$/)
    expect(document.screens[0].widgets).toEqual([])
  })

  it('creates every widget type with its contract defaults', () => {
    const box = createWidget('box')
    expect(box.type).toBe('box')
    expect(box.name).toBe('面板')
    expect(box.id).toMatch(/^w-[A-Za-z0-9_-]+$/)
    expect(box.rect).toEqual({ x: 0, y: 0, w: 320, h: 180 })
    expect(box.style).toEqual({
      background: '#0a0e12', borderColor: '#ffffff',
      borderWidth: 1, borderRadius: 8, opacity: 0.72,
    })

    const text = createWidget('text') as UiTextWidget
    expect(text.type).toBe('text')
    expect(text.rect).toEqual({ x: 0, y: 0, w: 320, h: 48 })
    expect(text.style).toEqual({
      color: '#f2f5f8', fontSize: 24, fontWeight: 400, textAlign: 'left',
    })
    expect(text.text).toBe('文本')
    expect(text.bindSlot).toBeUndefined()

    const image = createWidget('image')
    expect(image.type).toBe('image')
    expect(image.rect).toEqual({ x: 0, y: 0, w: 160, h: 160 })
    expect(image.style).toEqual({ fit: 'contain', opacity: 1 })
    expect(image.src).toBe('')

    const button = createWidget('button') as UiButtonWidget
    expect(button.type).toBe('button')
    expect(button.rect).toEqual({ x: 0, y: 0, w: 200, h: 56 })
    expect(button.style).toEqual({
      background: '#7dd3fc', color: '#0b1116',
      fontSize: 24, fontWeight: 600, borderRadius: 8,
    })
    expect(button.text).toBe('按钮')
    expect(button.action).toBe('none')
  })

  it('uses unique ids and starts new widgets at the origin', () => {
    const first = createWidget('box')
    const second = createWidget('box')
    expect(first.id).not.toBe(second.id)
    expect(second.rect).toEqual({ x: 0, y: 0, w: 320, h: 180 })
  })
})

describe('UI document operations', () => {
  it('finds screens and widgets by id', () => {
    const document = createDefaultDocument()
    const screen = document.screens[0]
    const widget = createWidget('text')
    screen.widgets.push(widget)
    expect(findScreen(document, screen.id)).toBe(screen)
    expect(findScreen(document, 'missing')).toBeUndefined()
    expect(findWidget(screen, widget.id)).toBe(widget)
    expect(findWidget(screen, null)).toBeUndefined()
  })

  it('duplicates directly above the source with a fresh id and suffix', () => {
    const screen = createScreen('HUD')
    const source = createWidget('text') as UiTextWidget
    source.bindSlot = '目标'
    screen.widgets.push(source)
    const copy = duplicateWidget(screen, source.id) as UiTextWidget
    expect(copy).not.toBeNull()
    expect(copy.id).not.toBe(source.id)
    expect(copy.name).toBe('文本 副本')
    expect(copy.bindSlot).toBe('目标')
    expect(copy.rect).not.toBe(source.rect)
    expect(copy.rect.x).toBe(8)
    expect(copy.rect.y).toBe(8)
    expect(screen.widgets.map((widget) => widget.id)).toEqual([source.id, copy.id])
    expect(duplicateWidget(screen, 'missing')).toBeNull()
  })

  it('moves a widget through the array and refuses to leave it', () => {
    const screen = createScreen('HUD')
    const lower = createWidget('box')
    const upper = createWidget('box')
    screen.widgets.push(lower, upper)
    expect(moveWidgetLayer(screen, lower.id, 1)).toBe(true)
    expect(screen.widgets.map((widget) => widget.id)).toEqual([upper.id, lower.id])
    expect(moveWidgetLayer(screen, lower.id, 1)).toBe(false)
    expect(moveWidgetLayer(screen, upper.id, -1)).toBe(false)
    expect(moveWidgetLayer(screen, 'missing', 1)).toBe(false)
  })

  it('removes and returns the widget', () => {
    const screen = createScreen('HUD')
    const widget = createWidget('image')
    screen.widgets.push(widget)
    expect(removeWidget(screen, widget.id)).toBe(widget)
    expect(screen.widgets).toEqual([])
    expect(removeWidget(screen, widget.id)).toBeNull()
  })

  it('reports the per-screen widget limit', () => {
    const document = createDefaultDocument()
    const screen = document.screens[0]
    screen.widgets = Array.from({ length: 200 }, (_, index) => {
      const widget = createWidget('box')
      widget.id = `w-${index}`
      return widget
    })
    expect(widgetLimitMessage(document, screen)).toBe('每个界面最多 200 个控件')
  })

  it('reports the total widget limit for a screen that is not full', () => {
    const document = createDefaultDocument()
    document.screens = []
    for (let screenIndex = 0; screenIndex < 5; screenIndex += 1) {
      const screen = createScreen(`screen-${screenIndex}`)
      screen.id = `s-${screenIndex}`
      screen.widgets = Array.from({ length: 199 }, (_, index) => {
        const widget = createWidget('box')
        widget.id = `w-${screenIndex}-${index}`
        return widget
      })
      document.screens.push(screen)
    }
    const target = createScreen('target')
    target.id = 's-target'
    target.widgets = Array.from({ length: 5 }, (_, index) => {
      const widget = createWidget('box')
      widget.id = `w-target-${index}`
      return widget
    })
    document.screens.push(target)
    expect(widgetLimitMessage(document, target)).toBe('总共最多 1000 个控件')
  })
})
