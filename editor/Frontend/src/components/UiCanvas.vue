<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Moveable from 'moveable'
import UiWidgetView from './UiWidgetView.vue'
import type { UiDocument, UiRect, UiScreen } from '../ui-editor/types'

const props = defineProps<{
  document: UiDocument
  screen: UiScreen
  selectedId: string | null
  projectUrl: string
  scale?: number
}>()

const emit = defineEmits<{
  (event: 'select', id: string | null): void
  (event: 'rectCommit', payload: { id: string; rect: UiRect }): void
}>()

const viewport = ref<HTMLElement | null>(null)
const stage = ref<HTMLElement | null>(null)
const autoScale = ref(1)
const zoom = computed(() => props.scale ?? autoScale.value)

const selectedWidget = computed(
  () => props.screen.widgets.find((widget) => widget.id === props.selectedId) ?? null,
)

const stageStyle = computed(() => ({
  width: `${props.document.resolution.width * zoom.value}px`,
  height: `${props.document.resolution.height * zoom.value}px`,
}))

let moveable: Moveable | null = null
let observer: ResizeObserver | null = null
let pendingDrag: UiRect | null = null
let pendingResize: UiRect | null = null
let suppressClick = false

function px(value: number): string {
  return `${value}px`
}

function clampRect(rect: UiRect): UiRect {
  const resolution = props.document.resolution
  const width = Math.max(1, Math.min(resolution.width, Math.round(rect.w)))
  const height = Math.max(1, Math.min(resolution.height, Math.round(rect.h)))
  return {
    x: Math.max(0, Math.min(resolution.width - width, Math.round(rect.x))),
    y: Math.max(0, Math.min(resolution.height - height, Math.round(rect.y))),
    w: width,
    h: height,
  }
}

function measure(): void {
  if (props.scale !== undefined) return
  const element = viewport.value
  if (!element) return
  const availableWidth = element.clientWidth - 48
  const availableHeight = element.clientHeight - 48
  if (availableWidth <= 0 || availableHeight <= 0) return
  const fit = Math.min(
    availableWidth / props.document.resolution.width,
    availableHeight / props.document.resolution.height,
  )
  autoScale.value = Math.max(0.05, fit)
}

function onWindowResize(): void {
  measure()
}

function destroyMoveable(): void {
  moveable?.destroy()
  moveable = null
  pendingDrag = null
  pendingResize = null
  suppressClick = false
}

function setupMoveable(): void {
  destroyMoveable()
  const widget = selectedWidget.value
  const container = stage.value
  if (!widget || !container || props.selectedId === null) return
  const target = container.querySelector<HTMLElement>(
    `[data-widget-id="${widget.id}"]`,
  )
  if (!target) return
  const factor = zoom.value
  const width = props.document.resolution.width
  const height = props.document.resolution.height
  const instance = new Moveable(container, {
    target,
    draggable: true,
    resizable: true,
    scalable: false,
    rotatable: false,
    warpable: false,
    pinchable: false,
    snappable: true,
    snapGridWidth: 8 * factor,
    snapGridHeight: 8 * factor,
    bounds: { left: 0, top: 0, right: width * factor, bottom: height * factor },
  })
  instance.on('dragStart', () => {
    suppressClick = true
  })
  instance.on('drag', (event) => {
    target.style.left = px(event.left)
    target.style.top = px(event.top)
    pendingDrag = {
      x: event.left / factor,
      y: event.top / factor,
      w: widget.rect.w,
      h: widget.rect.h,
    }
  })
  instance.on('dragEnd', () => {
    if (pendingDrag) emit('rectCommit', { id: widget.id, rect: clampRect(pendingDrag) })
    pendingDrag = null
  })
  instance.on('resizeStart', () => {
    suppressClick = true
  })
  instance.on('resize', (event) => {
    target.style.width = px(event.width)
    target.style.height = px(event.height)
    const drag = event.drag
    if (drag) {
      target.style.left = px(drag.left)
      target.style.top = px(drag.top)
    }
    const left = drag ? drag.left : widget.rect.x * factor
    const top = drag ? drag.top : widget.rect.y * factor
    pendingResize = {
      x: left / factor,
      y: top / factor,
      w: event.width / factor,
      h: event.height / factor,
    }
  })
  instance.on('resizeEnd', () => {
    if (pendingResize) emit('rectCommit', { id: widget.id, rect: clampRect(pendingResize) })
    pendingResize = null
  })
  moveable = instance
}

function onCanvasPointerDown(): void {
  // A new gesture starts here; only a drag/resize inside it should swallow the
  // click that the browser dispatches after the gesture.
  suppressClick = false
}

function onCanvasClick(event: MouseEvent): void {
  const target = event.target as Element | null
  if (!target) {
    emit('select', null)
    return
  }
  if (target.closest('.moveable-control-box, .moveable-line, .moveable-control')) return
  if (suppressClick) {
    suppressClick = false
    return
  }
  const element = target.closest('[data-widget-id]')
  if (element && viewport.value?.contains(element)) {
    emit('select', element.getAttribute('data-widget-id'))
    return
  }
  emit('select', null)
}

watch(
  () => [
    props.selectedId,
    props.screen.id,
    zoom.value,
    props.document.resolution.width,
    props.document.resolution.height,
  ] as const,
  async () => {
    await nextTick()
    setupMoveable()
  },
  { immediate: true },
)

watch(
  () => selectedWidget.value?.rect,
  async () => {
    await nextTick()
    moveable?.updateRect()
  },
  { deep: true },
)

watch(
  () => [props.document.resolution.width, props.document.resolution.height] as const,
  measure,
)

onMounted(() => {
  measure()
  if (typeof ResizeObserver !== 'undefined' && viewport.value) {
    observer = new ResizeObserver(measure)
    observer.observe(viewport.value)
  } else {
    window.addEventListener('resize', onWindowResize)
  }
  void nextTick().then(() => {
    measure()
    setupMoveable()
  })
})

onBeforeUnmount(() => {
  observer?.disconnect()
  observer = null
  window.removeEventListener('resize', onWindowResize)
  destroyMoveable()
})
</script>

<template>
  <div ref="viewport" class="ui-editor-canvas" @pointerdown.capture="onCanvasPointerDown" @click="onCanvasClick">
    <div ref="stage" class="ui-canvas-stage" :style="stageStyle">
      <UiWidgetView
        v-for="widget in screen.widgets"
        :key="widget.id"
        :data-widget-id="widget.id"
        :widget="widget"
        :scale="zoom"
        :project-url="projectUrl"
      />
    </div>
  </div>
</template>
