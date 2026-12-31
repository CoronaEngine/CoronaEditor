import { shallowRef } from 'vue'
import type { UiDocument, UiRect, UiScreen, UiWidget, UiWidgetType } from './types'

type StyleSpec = { label: string; css: string; unit?: 'px' } & (
  | { kind: 'color' }
  | { kind: 'number'; min: number; max: number; step: number }
  | { kind: 'select'; options: (number | string)[] }
)

export interface UiCatalog {
  format: UiDocument['format']
  screen: Pick<UiScreen, 'name' | 'visibleWhen'>
  resolution: UiDocument['resolution']
  widgets: { [K in UiWidgetType]: { defaults: Omit<Extract<UiWidget, { type: K }>, 'id'>; optional: string[] } }
  fields: Record<string, string>
  styles: Record<string, StyleSpec>
  rect: Record<keyof UiRect, [number, number]>
  positiveDimensions: string[]
  limits: { name: number; text: number; bindSlot: number; screens: number; perScreen: number;
    total: number; resolution: [number, number] }
  actions: Record<string, string>
  visibleWhen: Record<string, string>
  image: { roots: string[]; extensions: string[]; pattern: string }
  colorPattern: string
}

declare const __UI_CATALOG__: UiCatalog
// The live editor receives the authoritative snapshot with ui.load.
// Browser preview and unit tests use the Python export from Vite.
export const catalog = shallowRef<UiCatalog>(__UI_CATALOG__)

export function installUiCatalog(schema?: UiCatalog): void {
  const next = schema ?? __UI_CATALOG__
  if (next?.format !== 'corona.ui/1' || !next.widgets || !next.styles ||
      !Object.entries(next.widgets).every(([type, spec]) =>
        spec.defaults?.type === type && Object.keys(spec.defaults.style).every(key => next.styles[key]))) {
    throw new Error('UI 控件目录无效，请检查编辑器与引擎版本')
  }
  catalog.value = next
}
