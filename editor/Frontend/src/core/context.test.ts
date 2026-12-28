import { createApp, h, nextTick, ref } from 'vue'
import { expect, it } from 'vitest'
import { provideEditorContext, registerSelection, useEditorContext, type EditorContext } from './context'
import type { ViewMode } from '../ui/labels'

it('publishes only the active selection and retires unmounted panels', async () => {
  const mode = ref<ViewMode>('scene')
  const mounted = ref(true)
  const playing = ref(false)
  const widgetId = ref('w1')
  let read!: () => EditorContext
  const panels = {
    setup() {
      registerSelection('camera', () => ({ cameraId: 3 }))
      registerSelection('ui', () => ({
        screenId: 'main', screenName: 'Main', widgetId: widgetId.value, widgetName: 'Play',
      }))
      registerSelection('blueprint', () => ({
        documentId: 'bp1', name: 'Start', nodeIds: ['n1'], diagnostics: [],
      }))
      return () => null
    },
  }
  const consumer = {
    setup() {
      const context = useEditorContext()
      read = () => context.value
      return () => null
    },
  }
  const app = createApp({
    setup() {
      provideEditorContext(() => ({
        mode: mode.value, panel: 'camera', projectOpen: true, projectEpoch: 1, sceneId: 1,
        dirty: false, playing: playing.value, error: null, actor: { id: 5, guid: 'a', name: 'Cube' },
      }))
      return () => [mounted.value && h(panels), h(consumer)]
    },
  })
  app.mount(document.createElement('div'))
  try {
    expect(read().camera?.cameraId).toBe(3)
    expect(read().ui).toBeNull()
    mode.value = 'ui'
    expect(read().actor).toBeNull()
    expect(read().ui?.widgetId).toBe('w1')
    widgetId.value = 'w2'
    expect(read().ui?.widgetId).toBe('w2')
    mode.value = 'blueprint'
    expect(read().ui).toBeNull()
    expect(read().blueprint?.nodeIds).toEqual(['n1'])
    playing.value = true
    expect(read().blueprint).toBeNull()
    playing.value = false
    mounted.value = false
    await nextTick()
    expect(read().blueprint).toBeNull()
  } finally { app.unmount() }
})
