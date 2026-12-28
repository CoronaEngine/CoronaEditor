<script setup lang="ts">
import { markRaw, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  ConnectionMode,
  VueFlow,
  useVueFlow,
  type Connection,
  type Edge,
  type Node,
  type NodeChange,
  type EdgeChange,
  type NodeTypesObject,
} from '@vue-flow/core'
import { Controls } from '@vue-flow/controls'
import { MiniMap } from '@vue-flow/minimap'
import '@vue-flow/core/dist/style.css'
import '@vue-flow/core/dist/theme-default.css'
import '@vue-flow/controls/dist/style.css'
import '@vue-flow/minimap/dist/style.css'
import BlueprintNode from './nodes/BlueprintNode.vue'
import { setGraphEditListener } from '../blueprint/editEvents'
import { nodeDefinition } from '../blueprint/nodes/definitions'
import { CATEGORY_COLOURS } from '../blueprint/catalog'
import { createHistory } from '../blueprint/history'
import {
  copySelection as copyGraphSelection,
  pasteSelection as pasteGraphSelection,
  type ClipboardPayload,
} from '../blueprint/clipboard'
import { keepCenterOffset } from '../ui/zoom'
import {
  canConnect,
  createNode,
  edgeInto,
  fromCanvas,
  makeCanvasEdge,
  toCanvas,
  type CanvasEdge,
  type CanvasNode,
} from '../blueprint/nodes/graph'
import { createId } from '../blueprint/ids'
import type { BlueprintGraph } from '../blueprint/types'

const props = defineProps<{
  graph: BlueprintGraph
  issues?: Record<string, 'error' | 'warning'>
}>()
const emit = defineEmits<{ (e: 'change', graph: BlueprintGraph): void }>()

const initial = toCanvas(props.graph)
// Vue Flow 的 Node/Edge 泛型嵌套很深，在边界上用宽松类型，图本身的形状由 CanvasNode/CanvasEdge 保证。
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const nodes = ref<any[]>(initial.nodes)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const edges = ref<any[]>(initial.edges)
const nodeTypes = { blueprint: markRaw(BlueprintNode) } as unknown as NodeTypesObject
const canvas = ref<HTMLDivElement | null>(null)
const ready = ref(false)
const hint = ref<string | null>(null)

const { fitView, screenToFlowCoordinate, onInit, getViewport, setViewport } = useVueFlow()

let emitTimer: number | null = null
let hintTimer: number | null = null
/** 布局变化前记下的视图中心（流坐标）；变化后用来把画面放回原处。 */
let pendingCenter: { x: number; y: number } | null = null
const history = createHistory(50)
let applyingHistory = false
let clipboard: ClipboardPayload | null = null

function currentGraph(): BlueprintGraph {
  return fromCanvas(nodes.value as unknown as CanvasNode[], edges.value as unknown as CanvasEdge[])
}

function emitChange(): void {
  if (!ready.value) return
  if (emitTimer !== null) window.clearTimeout(emitTimer)
  emitTimer = window.setTimeout(() => {
    emitTimer = null
    if (applyingHistory) return
    const graph = currentGraph()
    history.push(graph)
    emit('change', graph)
  }, 150)
}

/** 把整份图放回画布（撤销/重做/粘贴都用它），并立即通知上层。 */
function applyGraph(graph: BlueprintGraph): void {
  applyingHistory = true
  const next = toCanvas(graph)
  nodes.value = next.nodes as unknown as Node[]
  edges.value = next.edges as unknown as Edge[]
  emit('change', graph)
  void nextTick(() => {
    applyingHistory = false
  })
}

function undo(): void {
  const graph = history.undo()
  if (graph) applyGraph(graph)
}

function redo(): void {
  const graph = history.redo()
  if (graph) applyGraph(graph)
}

function selectedIds(): Set<string> {
  const chosen = new Set<string>()
  for (const node of nodes.value as Array<{ id: string; selected?: boolean }>) {
    if (node.selected) chosen.add(node.id)
  }
  return chosen
}

function copyToClipboard(): void {
  const ids = selectedIds()
  if (ids.size === 0) return
  clipboard = copyGraphSelection(currentGraph(), ids)
  lostHint(`已复制 ${ids.size} 个节点`)
}

function pasteFromClipboard(): void {
  if (!clipboard || clipboard.nodes.length === 0) return
  applyGraph(pasteGraphSelection(currentGraph(), clipboard, 40, createId).graph)
}

function isTypingTarget(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null
  if (!element) return false
  const tag = element.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || element.isContentEditable
}

function onKeyDown(event: KeyboardEvent): void {
  if (isTypingTarget(event.target)) return
  const ctrl = event.ctrlKey || event.metaKey
  const key = event.key.toLowerCase()
  if (ctrl && (key === 'z' || key === 'y')) {
    event.preventDefault()
    if (key === 'y' || event.shiftKey) redo()
    else undo()
    return
  }
  if (ctrl && key === 'c') {
    event.preventDefault()
    copyToClipboard()
    return
  }
  if (ctrl && (key === 'v' || key === 'd')) {
    event.preventDefault()
    pasteFromClipboard()
  }
}

function lostHint(message: string): void {
  hint.value = message
  if (hintTimer !== null) window.clearTimeout(hintTimer)
  hintTimer = window.setTimeout(() => {
    hintTimer = null
    hint.value = null
  }, 2400)
}

/** 结构检查/编译诊断落到节点上：红点与描边在画布上直接可见。 */
function applyIssues(): void {
  const map = props.issues ?? {}
  let changed = false
  const next = (nodes.value as Array<{ id: string; data: Record<string, unknown> }>).map(
    (node) => {
      const issue = map[node.id]
      if (node.data.issue === issue) return node
      changed = true
      return { ...node, data: { ...node.data, issue } }
    },
  )
  if (changed) nodes.value = next as unknown as Node[]
}

watch(() => props.issues, applyIssues, { deep: true })

// 节点里的下拉/输入框改动后通过模块级监听器回到这里。
onMounted(() => {
  setGraphEditListener(emitChange)
  window.addEventListener('keydown', onKeyDown)
})
onBeforeUnmount(() => {
  setGraphEditListener(null)
  window.removeEventListener('keydown', onKeyDown)
})

function nodeColour(node: Node): string {
  const data = node.data as { nodeType?: string } | undefined
  const definition = data?.nodeType ? nodeDefinition(data.nodeType) : null
  if (!definition) return '#6b7280'
  return (CATEGORY_COLOURS as Record<string, string>)[definition.category] ?? '#6b7280'
}

function isValidConnection(connection: Connection): boolean {
  const check = canConnect(
    currentGraph(),
    { nodeId: connection.source, portId: connection.sourceHandle ?? '' },
    { nodeId: connection.target, portId: connection.targetHandle ?? '' },
  )
  return check.ok
}

function onConnect(connection: Connection): void {
  const graph = currentGraph()
  const target = { nodeId: connection.target, portId: connection.targetHandle ?? '' }
  const check = canConnect(
    graph,
    { nodeId: connection.source, portId: connection.sourceHandle ?? '' },
    target,
  )
  if (!check.ok) {
    lostHint(check.reason ?? '无法连接')
    return
  }
  // 输入端口只保留一条线：新连接替换旧连接。
  const existing = edgeInto(graph, target)
  if (existing) {
    const current = edges.value as unknown as Array<{ id: string }>
    edges.value = current.filter((item) => item.id !== existing.id) as unknown as Edge[]
  }

  const edge = {
    id: createId('e'),
    source: connection.source,
    sourcePort: connection.sourceHandle ?? '',
    target: connection.target,
    targetPort: connection.targetHandle ?? '',
  }
  edges.value = [...edges.value, makeCanvasEdge(graph, edge) as unknown as Edge]
  emitChange()
}

function onNodesChange(changes: NodeChange[]): void {
  if (!ready.value) return
  const relevant = changes.some(
    (change) =>
      change.type === 'add' ||
      change.type === 'remove' ||
      (change.type === 'position' && change.dragging === false),
  )
  if (relevant) emitChange()
}

function onEdgesChange(changes: EdgeChange[]): void {
  if (!ready.value) return
  const relevant = changes.some((change) => change.type === 'add' || change.type === 'remove')
  if (relevant) emitChange()
}

function addNode(type: string, position: { x: number; y: number }): void {
  const node = createNode(type, position)
  if (!node) return
  nodes.value = [
    ...nodes.value,
    {
      id: node.id,
      type: 'blueprint',
      position: node.position,
      data: { nodeType: node.type, fields: node.fields },
    } as unknown as Node,
  ]
  emitChange()
}

/** 节点库点击：放到画布中央（按当前视角换算坐标）。 */
function addNodeAtCenter(type: string): void {
  const rect = canvas.value?.getBoundingClientRect()
  if (!rect) {
    addNode(type, { x: 80, y: 80 })
    return
  }
  const position = screenToFlowCoordinate({
    x: rect.left + rect.width / 2 + ((nodes.value.length * 24) % 160) - 80,
    y: rect.top + rect.height / 2 + ((nodes.value.length * 18) % 120) - 60,
  })
  addNode(type, position)
}

function onDragOver(event: DragEvent): void {
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
}

function onDrop(event: DragEvent): void {
  event.preventDefault()
  const type =
    event.dataTransfer?.getData('application/corona-node') ||
    event.dataTransfer?.getData('text/plain')
  if (!type) return
  addNode(type, screenToFlowCoordinate({ x: event.clientX, y: event.clientY }))
}

onInit(() => {
  ready.value = true
  history.reset(currentGraph())
  applyIssues()
  nextTick(() => {
    fitView({ padding: 0.2, maxZoom: 1.1 })
  })
})

function serialize(): BlueprintGraph {
  return currentGraph()
}

function resetView(): void {
  fitView({ padding: 0.2, maxZoom: 1.1 })
}

/** 把视角对准某个节点（编译诊断跳转用）。 */
function focusNode(nodeId: string): void {
  fitView({ nodes: [nodeId], padding: 0.8, maxZoom: 1.4, duration: 250 })
}

function centerOfCanvas(): { x: number; y: number } | null {
  const rect = canvas.value?.getBoundingClientRect()
  if (!rect) return null
  return screenToFlowCoordinate({
    x: rect.left + rect.width / 2,
    y: rect.top + rect.height / 2,
  })
}

/**
 * 画布容器尺寸即将变化（例如代码面板展开/收起）时调用：
 * 记下当前视图中心对应的流坐标。
 */
function captureCenter(): void {
  pendingCenter = centerOfCanvas()
}

/**
 * 尺寸变化后调用：把同一个流坐标放回视图中心。
 * 保留用户自己的缩放与平移，不整体 fitView。
 */
async function restoreCenter(): Promise<void> {
  const previous = pendingCenter
  pendingCenter = null
  if (!previous) return
  await nextTick()
  const next = centerOfCanvas()
  if (!next) return
  const viewport = getViewport()
  const offset = keepCenterOffset(previous, next, viewport.zoom)
  setViewport({ ...viewport, x: viewport.x + offset.x, y: viewport.y + offset.y })
}

defineExpose({
  selectedIds,
  serialize,
  addNodeAtCenter,
  resetView,
  focusNode,
  captureCenter,
  restoreCenter,
})
</script>

<template>
  <div ref="canvas" class="node-canvas" @dragover="onDragOver" @drop="onDrop">
    <VueFlow
      v-model:nodes="nodes"
      v-model:edges="edges"
      :node-types="nodeTypes"
      :connection-mode="ConnectionMode.Strict"
      :is-valid-connection="isValidConnection"
      :delete-key-code="['Delete', 'Backspace']"
      :snap-to-grid="true"
      :snap-grid="[16, 16]"
      :fit-view-on-init="false"
      :min-zoom="0.2"
      :max-zoom="2"
      :zoom-on-double-click="false"
      @connect="onConnect"
      @nodes-change="onNodesChange"
      @edges-change="onEdgesChange"
    >
      <template #node-blueprint="nodeProps">
        <BlueprintNode v-bind="nodeProps" />
      </template>

      <MiniMap pannable zoomable :node-color="nodeColour" />
      <Controls />
    </VueFlow>

    <p v-if="hint" class="node-canvas-hint">{{ hint }}</p>
    <p v-if="nodes.length === 0" class="node-canvas-empty">
      从左侧节点库拖入或点击节点开始
    </p>
  </div>
</template>

