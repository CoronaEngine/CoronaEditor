import { createId } from '../blueprint/ids'
import {
  UI_FORMAT,
  type UiBoxWidget,
  type UiButtonWidget,
  type UiDocument,
  type UiImageWidget,
  type UiScreen,
  type UiTextWidget,
  type UiWidget,
  type UiWidgetType,
} from './types'

export const MAX_WIDGETS_PER_SCREEN = 200
export const MAX_WIDGETS_TOTAL = 1000

export function widgetLimitMessage(document: UiDocument, screen: UiScreen): string | null {
  if (screen.widgets.length >= MAX_WIDGETS_PER_SCREEN) {
    return '每个界面最多 200 个控件'
  }
  const total = document.screens.reduce((count, item) => count + item.widgets.length, 0)
  if (total >= MAX_WIDGETS_TOTAL) return '总共最多 1000 个控件'
  return null
}

export function createScreen(name = '界面'): UiScreen {
  return {
    id: createId('s'),
    name,
    visibleWhen: 'always',
    widgets: [],
  }
}

export function createDefaultDocument(): UiDocument {
  return {
    format: UI_FORMAT,
    resolution: { width: 1920, height: 1080 },
    screens: [createScreen('HUD')],
  }
}

export function createWidget(type: 'box'): UiBoxWidget
export function createWidget(type: 'text'): UiTextWidget
export function createWidget(type: 'image'): UiImageWidget
export function createWidget(type: 'button'): UiButtonWidget
export function createWidget(type: UiWidgetType): UiWidget
export function createWidget(type: UiWidgetType): UiWidget {
  if (type === 'box') {
    return {
      id: createId('w'),
      type: 'box',
      name: '面板',
      rect: { x: 0, y: 0, w: 320, h: 180 },
      style: {
        background: '#0a0e12',
        borderColor: '#ffffff',
        borderWidth: 1,
        borderRadius: 8,
        opacity: 0.72,
      },
    }
  }
  if (type === 'text') {
    return {
      id: createId('w'),
      type: 'text',
      name: '文本',
      rect: { x: 0, y: 0, w: 320, h: 48 },
      style: { color: '#f2f5f8', fontSize: 24, fontWeight: 400, textAlign: 'left' },
      text: '文本',
    }
  }
  if (type === 'image') {
    return {
      id: createId('w'),
      type: 'image',
      name: '图片',
      rect: { x: 0, y: 0, w: 160, h: 160 },
      style: { fit: 'contain', opacity: 1 },
      src: '',
    }
  }
  return {
    id: createId('w'),
    type: 'button',
    name: '按钮',
    rect: { x: 0, y: 0, w: 200, h: 56 },
    style: {
      background: '#7dd3fc',
      color: '#0b1116',
      fontSize: 24,
      fontWeight: 600,
      borderRadius: 8,
    },
    text: '按钮',
    action: 'none',
  }
}

export function findScreen(document: UiDocument, id: string | null): UiScreen | undefined {
  if (id === null) return undefined
  return document.screens.find((screen) => screen.id === id)
}

export function findWidget(screen: UiScreen, id: string | null): UiWidget | undefined {
  if (id === null) return undefined
  return screen.widgets.find((widget) => widget.id === id)
}

export function duplicateWidget(screen: UiScreen, id: string): UiWidget | null {
  const index = screen.widgets.findIndex((widget) => widget.id === id)
  if (index < 0) return null
  const source = screen.widgets[index]
  const copy = JSON.parse(JSON.stringify(source)) as UiWidget
  copy.id = createId('w')
  copy.name = `${source.name} 副本`
  copy.rect.x += 8
  copy.rect.y += 8
  screen.widgets.splice(index + 1, 0, copy)
  return copy
}

export function removeWidget(screen: UiScreen, id: string): UiWidget | null {
  const index = screen.widgets.findIndex((widget) => widget.id === id)
  if (index < 0) return null
  return screen.widgets.splice(index, 1)[0] ?? null
}

export function moveWidgetLayer(screen: UiScreen, id: string, amount: -1 | 1): boolean {
  const index = screen.widgets.findIndex((widget) => widget.id === id)
  if (index < 0) return false
  const next = index + amount
  if (next < 0 || next >= screen.widgets.length) return false
  const [widget] = screen.widgets.splice(index, 1)
  screen.widgets.splice(next, 0, widget)
  return true
}
