import { computed, inject, onScopeDispose, provide, shallowReactive, type ComputedRef, type InjectionKey } from 'vue'
import type { ViewMode } from '../ui/labels'

interface Workspace {
  sceneId: number | null
  projectOpen: boolean
  projectEpoch: number
  mode: ViewMode
  playing: boolean
  panel: string
  dirty: boolean
  actor: { id: number; guid: string; name: string; visible?: boolean; position?: number[] } | null
  error: string | null
}

interface Selections {
  camera: { cameraId: number | null }
  blueprint: {
    documentId: string
    name: string
    nodeIds: string[]
    positions?: { id: string; x: number; y: number }[]
    diagnostics: { nodeId?: string; message: string; severity: 'error' | 'warning' }[]
  }
  ui: { screenId: string; screenName: string; widgetId: string | null; widgetName: string | null; text?: string }
}

type SelectionsByPanel = { [K in keyof Selections]?: () => Selections[K] | null }
export type EditorContext = Workspace & { [K in keyof Selections]: Selections[K] | null }
const selectionKey: InjectionKey<SelectionsByPanel> = Symbol('panel selections')
const contextKey: InjectionKey<ComputedRef<EditorContext>> = Symbol('editor context')

// Keep the source of truth in each panel. Consumers see only the active editing surface.
export function provideEditorContext(workspace: () => Workspace) {
  const panels = shallowReactive<SelectionsByPanel>({})
  provide(selectionKey, panels)
  const context = computed<EditorContext>(() => {
    const state = workspace()
    const editing = !state.playing && state.sceneId !== null
    return {
      ...state,
      actor: editing && state.mode === 'scene' ? state.actor : null,
      camera: editing && state.mode === 'scene' && state.panel === 'camera' ? panels.camera?.() ?? null : null,
      blueprint: editing && state.mode === 'blueprint' ? panels.blueprint?.() ?? null : null,
      ui: editing && state.mode === 'ui' ? panels.ui?.() ?? null : null,
    }
  })
  provide(contextKey, context)
  return context
}

export function useEditorContext() {
  const context = inject(contextKey)
  if (!context) throw new Error('Editor context requires a workspace')
  return context
}

export function registerSelection<K extends keyof Selections>(panel: K, read: () => Selections[K] | null) {
  const panels = inject(selectionKey, null)
  if (!panels) return
  Object.assign(panels, { [panel]: read })
  onScopeDispose(() => {
    if (panels[panel] === read) delete panels[panel]
  })
}
