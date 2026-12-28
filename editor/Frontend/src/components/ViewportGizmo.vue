<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import type { ActorSummary, Transform } from '../corona'
import { reflection } from '../reflection'
import { recordEdit } from '../core/operations'
import { fieldAt, replaceAt, type FieldPath } from '../core/sceneHistory'
import { sameValue } from '../core/panelHistory'
import { dragValue, frameFor, handles, uniformScale, type FrameInput, type Handle, type Tool } from '../ui/gizmo'
import { transformWriter, type DragValue } from '../ui/transformWriter'

const props = defineProps<{ actor?: ActorSummary; scene: number; camera: FrameInput; disabled: boolean }>()
const emit = defineEmits<{
  busy: [value: boolean]
  accepted: [change: { scene: number; actor: number; guid: string; path: FieldPath; before: DragValue; after: DragValue }]
  refresh: []
  error: [message: string]
}>()
const tools = [
  { id: 'move', label: '平移', icon: 'M9 1v16M1 9h16M6 4l3-3 3 3M6 14l3 3 3-3M4 6L1 9l3 3M14 6l3 3-3 3' },
  { id: 'rotate', label: '旋转', icon: 'M15 7a6.4 6.4 0 1 0 .2 4M15 2v5h-5' },
  { id: 'scale', label: '缩放', icon: 'M2 9h7v7H2zM9 9l7-7M10 2h6v6M2 6V2h5M12 16h4v-5' },
] as const
const tool = ref<Tool>('move')
const colors = ['#ff6469', '#72df91', '#5da7ff']
const svg = ref<SVGSVGElement>()
const area = shallowRef({ width: 0, height: 0, left: 0, top: 0 })
const active = ref<number | null>(null)
const preview = shallowRef<Transform>()
const valueLabel = ref('')
const frame = computed(() => frameFor(props.camera, area.value.width, area.value.height))
const axes = computed(() => {
  const pose = preview.value ?? props.actor?.transform
  if (!pose || !frame.value) return []
  return handles(frame.value, pose, tool.value).filter(h => h.ring.length ||
    Math.hypot(h.tip.x - h.center.x, h.tip.y - h.center.y) > 14)
})
const center = computed(() => axes.value[0]?.center)
const axesPath = (h: Handle) => h.ring.length ? 'M' + h.ring.map(p => p.x + ',' + p.y).join(' L') + ' Z' :
  'M' + h.center.x + ',' + h.center.y + ' L' + h.tip.x + ',' + h.tip.y
function measure() {
  const box = svg.value?.getBoundingClientRect()
  if (box) area.value = { width: window.innerWidth, height: window.innerHeight, left: box.left, top: box.top }
}
let observer: ResizeObserver | undefined
let cancel: (() => void) | undefined
let disposed = false

function begin(e: PointerEvent, handle?: Handle) {
  const actor = props.actor
  if (e.button !== 0 || !actor || active.value !== null || props.disabled) return
  e.stopPropagation()
  e.preventDefault()
  const { scene } = props
  const { guid, id, transform } = actor
  const path: FieldPath = handle?.path ?? ['scale']
  const value = fieldAt(transform, path)
  if (!guid || (handle ? typeof value !== 'number' :
    !Array.isArray(value) || value.length !== 3 || !value.every(Number.isFinite))) return
  const initial: DragValue = Array.isArray(value) ? [value[0], value[1], value[2]] : value as number
  const journal = recordEdit
  const target = { documentId: scene, objectId: id, property: ['transform', ...path].join('.') }
  const valid = () => !disposed && journal === recordEdit && props.scene === scene && props.actor?.guid === guid
  const element = svg.value!
  const start = { x: e.clientX, y: e.clientY }
  element.setPointerCapture(e.pointerId)
  active.value = handle?.axis ?? 3
  emit('busy', true)
  let next = initial, frameId = 0, writing = false, finished = false, cancelling = false
  let lease: Awaited<ReturnType<typeof journal.reserve>> | undefined
  const ready = journal.reserve(target, () => finish(true)).then(value => {
    lease = value
  }, error => {
    finished = true
    cancelAnimationFrame(frameId)
    if (valid()) emit('error', error instanceof Error ? error.message : String(error))
    cleanup()
  })
  const object = reflection.bind().then(api => api.actor(scene, id))
  const writer = transformWriter(path, initial, guid,
    async () => (await object).read(['guid', 'transform']),
    async value => {
      const actor = await object
      lease!.check()
      await actor.properties.transform.set(value, lease!.operationId)
    }, valid)

  function update(event: PointerEvent) {
    if (event.pointerId !== e.pointerId || finished) return
    const end = { x: event.clientX, y: event.clientY }
    if (Array.isArray(initial)) {
      next = uniformScale(start, end, initial, event.ctrlKey)
      valueLabel.value = next.map(v => v.toFixed(2)).join(' × ')
    } else if (handle) {
      next = dragValue(handle, start, end, initial, event.ctrlKey)
      valueLabel.value = 'XYZ'[handle.axis] + '  ' + (handle.tool === 'rotate' ?
        (next * 180 / Math.PI).toFixed(1) + '°' : next.toFixed(3))
    }
    preview.value = replaceAt(transform, path, next) as Transform
    if (!frameId && !writing) frameId = requestAnimationFrame(pump)
  }
  function release(event: PointerEvent) {
    if (event.pointerId !== e.pointerId || finished) return
    if (event.type === 'pointerup') update(event)
    finish(event.type !== 'pointerup')
  }
  function finish(rollback: boolean) {
    if (finished) return
    finished = true
    cancelling = rollback
    if (rollback) next = initial
    cancelAnimationFrame(frameId)
    if (!writing) void pump()
  }
  function cleanup(failed = false) {
    void lease?.finish(failed || cancelling || sameValue(initial, writer.last))
    element.removeEventListener('pointermove', update)
    element.removeEventListener('pointerup', release)
    element.removeEventListener('pointercancel', release)
    element.removeEventListener('lostpointercapture', release)
    if (element.hasPointerCapture(e.pointerId)) element.releasePointerCapture(e.pointerId)
    cancel = undefined
    preview.value = undefined
    active.value = null
    valueLabel.value = ''
    emit('busy', false)
    emit('refresh')
  }
  async function pump() {
    frameId = 0
    writing = true
    try {
      await ready
      if (!lease) return
      lease.check()
      const finalSample = finished
      await writer.write(next, finalSample && !sameValue(initial, next))
      if (finished && !finalSample) await writer.write(next, !sameValue(initial, next))
    } catch (reason) {
      if (valid()) {
        const conflict = (reason as { code?: string })?.code === 'CONFLICT'
        journal({ domain: 'scene', action: conflict ? 'gizmo.conflict' : 'gizmo.error', target,
          before: initial, after: writer.last })
        emit('error', reason instanceof Error ? reason.message : String(reason))
        if (!conflict) accept()
      }
      cleanup(true)
      return
    } finally {
      writing = false
    }
    if (finished) {
      if (valid() && !cancelling) accept()
      cleanup()
    } else if (!sameValue(writer.last, next)) frameId = requestAnimationFrame(pump)
  }
  function accept() {
    if (sameValue(writer.last, initial)) return
    journal({ domain: 'scene', action: 'property.update', target, before: initial, after: writer.last }, lease)
    emit('accepted', { scene, actor: id, guid, path: ['transform', ...path],
      before: initial, after: writer.last })
  }
  cancel = () => finish(true)
  element.addEventListener('pointermove', update)
  element.addEventListener('pointerup', release)
  element.addEventListener('pointercancel', release)
  element.addEventListener('lostpointercapture', release)
}
function abort() { cancel?.() }
function keydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && cancel) {
    event.preventDefault()
    abort()
  }
}
watch(() => [props.scene, props.actor?.guid], ([scene, guid], [was, old]) => {
  if (scene !== was || guid !== old) abort()
})
onMounted(() => {
  measure()
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(measure)
    observer.observe(svg.value!)
  }
  window.addEventListener('resize', measure)
  window.addEventListener('blur', abort)
  window.addEventListener('keydown', keydown)
})
onBeforeUnmount(() => {
  disposed = true
  abort()
  observer?.disconnect()
  window.removeEventListener('resize', measure)
  window.removeEventListener('blur', abort)
  window.removeEventListener('keydown', keydown)
})
</script>

<template>
  <svg ref="svg" class="gizmo" aria-label="物体变换操作轴">
    <g v-if="center" :transform="'translate(' + -area.left + ' ' + -area.top + ')'">
      <g v-for="h in axes" :key="h.axis" class="axis-handle" :class="{ selected: active === h.axis }"
        :style="{ color: colors[h.axis] }" :data-axis="'XYZ'[h.axis]" @pointerdown="begin($event, h)">
        <title>{{ tools.find(t => t.id === tool)?.label }} {{ 'XYZ'[h.axis] }} 轴 · Ctrl 吸附 · Esc 取消</title>
        <path :d="axesPath(h)" stroke="transparent" stroke-width="14" pointer-events="stroke" />
        <path :d="axesPath(h)" stroke="#0009" stroke-width="5" />
        <path :d="axesPath(h)" stroke="currentColor" stroke-width="2.6" />
        <g v-if="tool !== 'rotate'" :transform="'translate(' + h.tip.x + ' ' + h.tip.y + ')'"
          fill="currentColor" pointer-events="all">
          <path v-if="tool === 'move'" d="M5 0 L-10 -5 L-10 5Z"
            :transform="'rotate(' + Math.atan2(h.vector.y, h.vector.x) * 180 / Math.PI + ')'" />
          <rect v-else x="-5" y="-5" width="10" height="10" rx="1" />
          <text :x="14 * Math.cos(Math.atan2(h.vector.y,h.vector.x))" :y="14 * Math.sin(Math.atan2(h.vector.y,h.vector.x)) + 4">{{ 'XYZ'[h.axis] }}</text>
        </g>
      </g>
      <rect v-if="tool === 'scale'" :x="center.x - 7" :y="center.y - 7" width="14" height="14" rx="2"
        data-axis="XYZ" class="uniform" pointer-events="all" stroke="#24272c" @pointerdown="begin($event)">
        <title>等比缩放 · 向右或向上拖动放大</title>
      </rect>
      <circle v-else :cx="center.x" :cy="center.y" r="4" fill="white" stroke="#222" />
    </g>
  </svg>
  <div class="gizmo-tools" role="group" aria-label="变换工具" @pointerdown.stop>
    <button v-for="item in tools" :key="item.id" :data-tool="item.id" :aria-pressed="tool === item.id"
      :disabled="active !== null" :title="item.label + ' · Ctrl 吸附 · Esc 取消'" @click="tool = item.id">
      <svg width="15" height="15" viewBox="0 0 18 18"><path :d="item.icon" /></svg>{{ item.label }}
    </button>
  </div>
  <div v-if="valueLabel" class="readout">{{ valueLabel }} · Ctrl 吸附 · Esc 取消</div>
</template>

<style scoped>
.gizmo { position: absolute; inset: 0; width: 100%; height: 100%; overflow: hidden; pointer-events: none; fill: none; }
.uniform { fill: white; cursor: nesw-resize; }
.uniform:hover { fill: #ffdc67; }
.axis-handle { cursor: grab; stroke-linecap: round; }
.axis-handle:hover, .axis-handle.selected { color: #ffdc67 !important; cursor: grabbing; }
text { font: bold 12px system-ui; text-anchor: middle; paint-order: stroke; stroke: #111b; stroke-width: 3; }
.gizmo-tools, .readout {
  position: absolute; left: 50%; transform: translateX(-50%); padding: 3px; border: 1px solid #ffffff2a;
  border-radius: 6px; background: #24272cef; box-shadow: 0 2px 8px #0004; white-space: nowrap;
}
.gizmo-tools { top: 10px; display: flex; gap: 2px; }
button { display: flex; align-items: center; gap: 5px; font-size: 12px; border-radius: 4px; padding: 4px 8px;
  border: none; background: transparent; color: #d0d4dc; cursor: pointer; }
button:hover { background: #ffffff17; }
button[aria-pressed=true] { background: #3267a9; color: white; }
button path { stroke: currentColor; fill: none; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.readout { bottom: 16px; color: #fff; font: 12px monospace; padding: 6px 10px; pointer-events: none; }
</style>
