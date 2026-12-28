<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import type { ActorInfo, ActorSummary, Transform, Vec3Json } from '../corona'
import { reflection } from '../reflection'
import { recordEdit } from '../core/operations'
import { fieldAt, replaceAt, type FieldPath } from '../core/sceneHistory'
import { sameValue } from '../core/panelHistory'
import { boundsCenter, dragValue, frameFor, handles, keepCenter, uniformScale, type FrameInput, type Handle, type Tool } from '../ui/gizmo'
import { transformWriter, type DragValue } from '../ui/transformWriter'

const props = defineProps<{ actor?: ActorSummary; scene: number; camera: FrameInput; disabled: boolean }>()
const emit = defineEmits<{
  busy: [value: boolean]
  accepted: [change: { scene: number; actor: number; guid: string; path: FieldPath; before: DragValue; after: DragValue }]
  transform: [scene: number, actor: number, pose: Transform, guid: string]
  refresh: []
  focus: []
  error: [message: string]
}>()
const tools = [
  { id: 'move', label: '平移', icon: 'M9 1v16M1 9h16M6 4l3-3 3 3M6 14l3 3 3-3M4 6L1 9l3 3M14 6l3 3-3 3' },
  { id: 'rotate', label: '旋转', icon: 'M15 7a6.4 6.4 0 1 0 .2 4M15 2v5h-5' },
  { id: 'scale', label: '缩放', icon: 'M2 9h7v7H2zM9 9l7-7M10 2h6v6M2 6V2h5M12 16h4v-5' },
] as const
const tool = ref<Tool>('move')
const visible = ref(true)
const centered = ref(true)
const localCenter = shallowRef<Vec3Json>()
const loading = ref(false)
// Bounds belong to the mesh. Read once per selection/asset transition, never per drag sample.
watch([() => props.scene, () => props.actor?.id, () => props.actor?.guid, () => props.actor?.asset],
  async ([scene, id, guid, asset], _, cleanup) => {
    localCenter.value = undefined
    loading.value = id !== undefined && asset === 'ready'
    if (id === undefined || !loading.value) return
    let stale = false
    cleanup(() => { stale = true })
    try {
      const obj = (await reflection.bind()).actor(scene, id)
      const info = await obj.read<Pick<ActorInfo, 'guid' | 'bounds'>>(['guid', 'bounds'])
      if (!stale && info.guid === guid) localCenter.value = boundsCenter(info.bounds)
    } catch {
      // A missing geometry or older host still supports the actor pivot.
    } finally {
      if (!stale) loading.value = false
    }
  }, { immediate: true })
const pivot = computed(() => centered.value ? localCenter.value : undefined)
const colors = ['#ff6469', '#72df91', '#5da7ff']
const svg = ref<SVGSVGElement>()
const area = shallowRef({ width: 0, height: 0, left: 0, top: 0 })
const active = ref<number | null>(null)
const preview = shallowRef<Transform>()
const valueLabel = ref('')
const frame = computed(() => frameFor(props.camera, area.value.width, area.value.height))
const axes = computed(() => {
  if (!visible.value || (centered.value && loading.value)) return []
  const pose = preview.value ?? props.actor?.transform
  if (!pose || !frame.value) return []
  return handles(frame.value, pose, tool.value, pivot.value).filter(h => h.ring.length ||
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
  const channel: FieldPath = handle?.path ?? ['scale']
  const value = fieldAt(transform, channel)
  if (!guid || (handle ? typeof value !== 'number' :
    !Array.isArray(value) || value.length !== 3 || !value.every(Number.isFinite))) return
  const input: number | Vec3Json = Array.isArray(value) ? [value[0], value[1], value[2]] : value as number
  // Rotation/scale around an offset pivot also changes position. Lease, write and undo one TRS.
  const local = tool.value !== 'move' && pivot.value?.some(v => v !== 0) ? pivot.value : undefined
  const path = local ? [] : channel
  const initial: DragValue = local ? transform : input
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
  let applied: Transform | undefined
  const writer = transformWriter(path, initial, guid,
    async () => (await object).read(['guid', 'transform']),
    async value => {
      const actor = await object
      lease!.check()
      await actor.properties.transform.set(value, lease!.operationId)
      applied = value
    }, valid)

  function update(event: PointerEvent) {
    if (event.pointerId !== e.pointerId || finished) return
    const end = { x: event.clientX, y: event.clientY }
    let sample: number | Vec3Json
    if (Array.isArray(input)) {
      sample = uniformScale(start, end, input, event.ctrlKey)
      valueLabel.value = sample.map(v => v.toFixed(2)).join(' × ')
    } else if (handle) {
      sample = dragValue(handle, start, end, input, event.ctrlKey)
      valueLabel.value = 'XYZ'[handle.axis] + '  ' + (handle.tool === 'rotate' ?
        (sample * 180 / Math.PI).toFixed(1) + '°' : sample.toFixed(3))
    } else return
    const changed = replaceAt(transform, channel, sample) as Transform
    preview.value = local ? keepCenter(transform, changed, local) : changed
    next = local ? preview.value : sample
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
    if (applied) emit('transform', scene, id, applied, guid)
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
  <div class="gizmo-tools" role="group" aria-label="Gizmo 变换工具" @pointerdown.stop @wheel.stop>
    <div class="tool-row">
      <button class="toggle" data-action="toggle-gizmo" :aria-pressed="visible" :disabled="active !== null"
        :title="visible ? '隐藏操作轴' : '显示操作轴'" @click="visible = !visible">
        <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
          <path d="M8 11V2m-2 2 2-2 2 2" stroke="#72df91" />
          <path d="M8 11l8 3m-1-3 1 3-3 1" stroke="#ff6469" />
          <path d="M8 11l-6 5m0-3v3h3" stroke="#5da7ff" />
        </svg>Gizmo<span>{{ visible ? '开' : '关' }}</span>
      </button>
      <button v-for="item in tools" :key="item.id" :data-tool="item.id" :aria-pressed="visible && tool === item.id"
        :disabled="active !== null" :title="item.label + ' · Ctrl 吸附 · Esc 取消'" @click="visible = true; tool = item.id">
        <svg width="15" height="15" viewBox="0 0 18 18"><path :d="item.icon" /></svg>{{ item.label }}
      </button>
      <button data-action="gizmo-pivot" :disabled="active !== null" :aria-pressed="centered"
        :title="centered ? '当前使用模型中心，点击切换到物体原点' : '当前使用物体原点，点击切换到模型中心'"
        @click="centered = !centered">{{ centered ? '中心' : '原点' }}</button>
      <button data-action="focus-gizmo" :disabled="!actor || disabled || active !== null"
        title="将视角对准选中的物体" @click="emit('focus')">
        <svg width="15" height="15" viewBox="0 0 18 18"><path d="M2 6V2h4m6 0h4v4m0 6v4h-4m-6 0H2v-4M6 9a3 3 0 1 0 6 0a3 3 0 1 0-6 0" /></svg>聚焦
      </button>
    </div>
    <div v-if="visible && active === null" class="tool-hint" role="status">
      <template v-if="!actor">在左侧「层级」选中物体，即可显示操作轴</template>
      <template v-else-if="centered && loading">正在读取模型中心…</template>
      <template v-else-if="!center">未显示操作轴，请尝试「聚焦」</template>
      <template v-else>{{ tool === 'rotate' ? '拖动彩色圆环旋转' : tool === 'scale' ? '拖动轴端缩放，拖动中心等比缩放' : '拖动彩色箭头平移' }} · Ctrl 吸附</template>
    </div>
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
.gizmo-tools { top: 10px; max-width: calc(100% - 12px); cursor: default; }
.tool-row { display: flex; flex-wrap: wrap; justify-content: center; gap: 2px; }
.tool-hint { padding: 4px 6px 2px; color: #c9d4e6; font-size: 11px; text-align: center; white-space: normal; }
button { display: flex; align-items: center; gap: 5px; font-size: 12px; border-radius: 4px; padding: 4px 8px;
  border: none; background: transparent; color: #d0d4dc; cursor: pointer; }
button:hover:enabled { background: #ffffff17; }
button:disabled { opacity: .5; cursor: default; }
button[aria-pressed=true] { background: #3267a9; color: white; }
button path { fill: none; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
button path:not([stroke]) { stroke: currentColor; }
.toggle[aria-pressed=true] { background: #ffffff10; }
.toggle span { color: #aaaeb8; font-size: 11px; }
.toggle[aria-pressed=true] span { color: #72df91; }
@container (max-width: 400px) {
  button { padding: 4px; }
  button:not(.toggle) svg { display: none; }
}
.readout { bottom: 16px; color: #fff; font: 12px monospace; padding: 6px 10px; pointer-events: none; }
</style>
