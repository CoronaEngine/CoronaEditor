import { createId } from '../blueprint/ids'
import { catalog } from './catalog'
import type { UiDocument, UiScreen, UiWidget, UiWidgetType } from './types'

export function widgetLimitMessage(document: UiDocument, screen: UiScreen): string | null {
  const { perScreen, total } = catalog.value.limits
  if (screen.widgets.length >= perScreen) return `每个界面最多 ${perScreen} 个控件`
  const count = document.screens.reduce((sum, item) => sum + item.widgets.length, 0)
  return count >= total ? `总共最多 ${total} 个控件` : null
}

export function createScreen(name = '界面'): UiScreen {
  return { id: createId('s'), name, visibleWhen: catalog.value.screen.visibleWhen, widgets: [] }
}

export function createDefaultDocument(): UiDocument {
  const { format, resolution, screen } = catalog.value
  return { format, resolution: { ...resolution }, screens: [createScreen(screen.name)] }
}

export function createWidget<T extends UiWidgetType>(type: T): Extract<UiWidget, { type: T }> {
  const defaults = catalog.value.widgets[type].defaults
  return { ...defaults, id: createId('w'), rect: { ...defaults.rect }, style: { ...defaults.style } } as
    Extract<UiWidget, { type: T }>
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
