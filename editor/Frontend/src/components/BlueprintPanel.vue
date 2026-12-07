<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import NodeCanvas from './NodeCanvas.vue'
import CodePreview from './CodePreview.vue'
import { CATEGORY_COLOURS, CATEGORY_LABELS, CATEGORY_ORDER } from '../blueprint/catalog'
import { compileGraph } from '../blueprint/compiler/codegen'
import type { CompiledScript } from '../blueprint/compiler/types'
import { createDocument as makeDocument, inspectDocument, normalizeImportedGraph } from '../blueprint/documents'
import { emptyGraph } from '../blueprint/nodes/graph'
import { NODE_DEFINITIONS } from '../blueprint/nodes/definitions'
import { setSceneActors, setSceneCameras } from '../blueprint/sceneOptions'
import { BlueprintStore } from '../blueprint/storage'
import type {
  BlueprintDocument,
  BlueprintGraph,
  BlueprintSummary,
  BlockingIssue,
} from '../blueprint/types'
import { corona } from '../corona'

const props = defineProps<{ scene: number | null }>()

const store = new BlueprintStore()
const documents = ref<BlueprintSummary[]>([])
const current = ref<BlueprintDocument | null>(null)
const issues = ref<BlockingIssue[]>([])
const dirty = ref(false)
const error = ref<string | null>(null)
const savedAt = ref<number | null>(null)
const canvasKey = ref(0)
const confirmDelete = ref<string | null>(null)
const knownActors = ref<Set<number>>(new Set())
const knownCameras = ref<Set<number>>(new Set())
const canvas = ref<InstanceType<typeof NodeCanvas> | null>(null)
const importInput = ref<HTMLInputElement | null>(null)
const compiled = ref<CompiledScript | null>(null)
const compiledStale = ref(false)

let saveTimer: number | null = null

const backendLabel = computed(() => {
  if (store.backend === 'bridge') return '引擎桥接（blueprint.*）'
  if (store.backend === 'local') return '浏览器本地存储（引擎接口未接）'
  return '仅本次会话（localStorage 不可用）'
})

const compileSummary = computed(() => {
  if (!compiled.value) return '未编译'
  const errors = compiled.value.diagnostics.filter((item) => item.severity === 'error').length
  if (errors > 0) return `${errors} 个错误`
  const warnings = compiled.value.diagnostics.filter((item) => item.severity === 'warning').length
  return warnings > 0 ? `通过（${warnings} 个警告）` : '通过'
})

/** 节点库：按分类分组。 */
const palette = computed(() =>
  CATEGORY_ORDER.map((category) => ({
    category,
    label: CATEGORY_LABELS[category],
    colour: CATEGORY_COLOURS[category],
    nodes: NODE_DEFINITIONS.filter((definition) => definition.category === category),
  })).filter((group) => group.nodes.length > 0),
)

function describe(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function timeLabel(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleTimeString('zh-CN', { hour12: false })
  } catch {
    return ''
  }
}

function inspect(): void {
  if (!current.value) return
  issues.value = inspectDocument(current.value, {
    actors: knownActors.value,
    cameras: knownCameras.value,
  })
}

/** 对象/相机下拉的数据源：当前场景里的对象与相机。 */
function loadActors(): void {
  const scene = props.scene
  if (scene === null) {
    setSceneActors([])
    setSceneCameras([])
    knownActors.value = new Set()
    knownCameras.value = new Set()
    return
  }
  try {
    const actors = corona.listActors(scene).map((actor) => ({ id: actor.id, name: actor.name }))
    const cameras = corona.listCameras(scene).map((camera) => ({ id: camera.id }))
    setSceneActors(actors)
    setSceneCameras(cameras)
    knownActors.value = new Set(actors.map((actor) => actor.id))
    knownCameras.value = new Set(cameras.map((camera) => camera.id))
  } catch {
    // 桥接未注入或场景刚被删除：下拉退回「没有对象」，不阻塞画布。
    setSceneActors([])
    setSceneCameras([])
    knownActors.value = new Set()
    knownCameras.value = new Set()
  }
  inspect()
}

function clearSaveTimer(): void {
  if (saveTimer !== null) {
    window.clearTimeout(saveTimer)
    saveTimer = null
  }
}

/**
 * 把画布的当前内容取回文档。
 * 自动保存有 600ms 防抖，直接切文档会漏掉这段时间里的编辑；切换前必须先取一次。
 */
function captureCanvas(): void {
  const document = current.value
  const instance = canvas.value
  if (!document || !instance) return
  try {
    const graph = instance.serialize()
    if (JSON.stringify(graph) === JSON.stringify(document.graph)) return
    document.graph = graph
    dirty.value = true
    inspect()
  } catch {
    // 画布正在销毁时读不到内容，保留文档里已有的状态。
  }
}

function saveToScene(scene: number): void {
  const document = current.value
  if (!document) return
  clearSaveTimer()
  try {
    error.value = null
    store.save(scene, document.id, { name: document.name, graph: document.graph })
    document.updated_at = Date.now()
    savedAt.value = document.updated_at
    dirty.value = false
    documents.value = store.list(scene)
  } catch (reason) {
    error.value = describe(reason)
  }
}

function saveNow(): void {
  const scene = props.scene
  if (scene === null) return
  captureCanvas()
  saveToScene(scene)
}

function scheduleSave(): void {
  clearSaveTimer()
  saveTimer = window.setTimeout(() => {
    saveTimer = null
    saveNow()
  }, 600)
}

/** 切换文档、场景或离开页面前把未保存的内容落盘。 */
function flush(scene: number | null = props.scene): void {
  if (dirty.value && scene !== null) saveToScene(scene)
  else clearSaveTimer()
}

function selectDocument(id: string, options: { discard?: boolean } = {}): void {
  const scene = props.scene
  if (scene === null) return
  if (options.discard) {
    // 「重新载入」：丢掉画布上的改动，直接读回存储里的版本。
    clearSaveTimer()
    dirty.value = false
  } else {
    captureCanvas()
    flush()
  }
  let document: BlueprintDocument | null = null
  try {
    document = store.get(scene, id)
  } catch (reason) {
    error.value = describe(reason)
    return
  }
  if (!document) {
    error.value = `蓝图 ${id} 读取失败`
    return
  }
  error.value = null
  current.value = document
  dirty.value = false
  savedAt.value = document.updated_at
  compiled.value = null
  compiledStale.value = false
  inspect()
  // 强制重建画布，把载入的图放到新的工作区上。
  canvasKey.value += 1
}

function reload(preferredId?: string): void {
  const scene = props.scene
  if (scene === null) {
    documents.value = []
    current.value = null
    issues.value = []
    dirty.value = false
    return
  }
  try {
    error.value = null
    documents.value = store.list(scene)
  } catch (reason) {
    error.value = describe(reason)
    documents.value = []
    return
  }
  loadActors()
  // 当前文档属于别的场景时不能沿用它的 id，否则会去新场景里找一个不存在的文档。
  const currentId = current.value?.id
  const keepCurrent = currentId !== undefined && documents.value.some((item) => item.id === currentId)
  const target = preferredId ?? (keepCurrent ? currentId : undefined) ?? documents.value[0]?.id
  if (target) selectDocument(target)
  else {
    current.value = null
    issues.value = []
    dirty.value = false
    savedAt.value = null
  }
}

function createNew(): void {
  const scene = props.scene
  if (scene === null) return
  captureCanvas()
  flush()
  try {
    error.value = null
    const document = makeDocument(scene, documents.value)
    store.save(scene, document.id, { name: document.name, graph: document.graph })
    reload(document.id)
  } catch (reason) {
    error.value = describe(reason)
  }
}

function onCanvasChange(graph: BlueprintGraph): void {
  const document = current.value
  if (!document) return
  document.graph = graph
  dirty.value = true
  if (compiled.value) compiledStale.value = true
  inspect()
  scheduleSave()
}

function renameCurrent(): void {
  if (!current.value) return
  dirty.value = true
  if (compiled.value) compiledStale.value = true
  scheduleSave()
}

function compilePreview(): void {
  const document = current.value
  if (!document) return
  try {
    error.value = null
    compiled.value = compileGraph(document.graph, { id: document.id, name: document.name })
    compiledStale.value = false
  } catch (reason) {
    error.value = `编译失败：${describe(reason)}`
  }
}

function focusNode(nodeId: string): void {
  // 诊断跳转后收起代码面板，让用户直接看到被定位的节点。
  compiled.value = null
  canvas.value?.focusNode(nodeId)
}

function reloadCurrent(): void {
  const document = current.value
  if (!document) return
  selectDocument(document.id, { discard: true })
}

function clearCanvas(): void {
  const document = current.value
  if (!document) return
  document.graph = emptyGraph()
  dirty.value = true
  if (compiled.value) compiledStale.value = true
  inspect()
  canvasKey.value += 1
  saveNow()
}

function runCheck(): void {
  inspect()
}

function requestDelete(id: string): void {
  confirmDelete.value = id
}

function confirmRemove(): void {
  const scene = props.scene
  const id = confirmDelete.value
  confirmDelete.value = null
  if (scene === null || id === null) return
  // 删除不需要保存：先停掉待触发的自动保存，免得把刚删的文档又写回去。
  clearSaveTimer()
  dirty.value = false
  try {
    store.remove(scene, id)
    if (current.value?.id === id) current.value = null
    reload()
  } catch (reason) {
    error.value = describe(reason)
  }
}

function exportJson(): void {
  const document = current.value
  if (!document) return
  const payload = {
    format: 'corona.blueprint.v2',
    name: document.name,
    graph: document.graph,
  }
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = window.document.createElement('a')
  anchor.href = url
  anchor.download = `${document.name}.blueprint.json`
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function onImport(event: Event): void {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  const scene = props.scene
  if (!file || scene === null) return
  file
    .text()
    .then((text) => {
      const parsed: unknown = JSON.parse(text)
      const graph = normalizeImportedGraph(parsed)
      if (!graph) throw new Error('文件里没有可用的节点图数据')
      const payload = isRecord(parsed) ? parsed : {}
      const baseName = typeof payload.name === 'string' && payload.name.length > 0
        ? `${payload.name}（导入）`
        : undefined
      captureCanvas()
      flush()
      const document = makeDocument(scene, documents.value)
      store.save(scene, document.id, { name: baseName ?? document.name, graph })
      reload(document.id)
    })
    .catch((reason) => {
      error.value = `导入失败：${describe(reason)}`
    })
    .finally(() => {
      input.value = ''
    })
}

function onPaletteDragStart(event: DragEvent, type: string): void {
  if (!event.dataTransfer) return
  event.dataTransfer.setData('application/corona-node', type)
  event.dataTransfer.setData('text/plain', type)
  event.dataTransfer.effectAllowed = 'copy'
}

function addPaletteNode(type: string): void {
  canvas.value?.addNodeAtCenter(type)
}

onMounted(() => reload())

onBeforeUnmount(() => {
  captureCanvas()
  flush()
})

watch(
  () => props.scene,
  (next, previous) => {
    // 场景切换后 props.scene 已经是新值：旧场景的未保存内容必须写回旧场景。
    captureCanvas()
    flush(previous ?? null)
    reload()
  },
)
</script>

<template>
  <div class="blueprint">
    <aside class="blueprint-rail blueprint-rail-left">
      <div class="blueprint-head">
        <h2>蓝图</h2>
        <button class="primary" :disabled="scene === null" @click="createNew">新建</button>
      </div>
      <div class="blueprint-list">
        <div
          v-for="document in documents"
          :key="document.id"
          class="blueprint-row"
          :class="{ selected: document.id === current?.id }"
          @click="selectDocument(document.id)"
        >
          <span class="blueprint-row-name">{{ document.name }}</span>
          <span class="blueprint-row-time">{{ timeLabel(document.updated_at) }}</span>
          <button class="tiny" title="删除" @click.stop="requestDelete(document.id)">×</button>
        </div>
        <p v-if="documents.length === 0" class="muted">
          {{ scene === null ? '先在左侧选择一个场景' : '这个场景还没有蓝图' }}
        </p>
      </div>

      <div class="blueprint-palette">
        <h3>节点库</h3>
        <div v-for="group in palette" :key="group.category" class="palette-group">
          <p class="palette-title" :style="{ color: group.colour }">{{ group.label }}</p>
          <button
            v-for="node in group.nodes"
            :key="node.type"
            class="palette-item"
            :title="node.tooltip ?? node.label"
            draggable="true"
            @dragstart="onPaletteDragStart($event, node.type)"
            @click="addPaletteNode(node.type)"
          >
            <span class="palette-dot" :style="{ background: group.colour }"></span>
            {{ node.label }}
          </button>
        </div>
      </div>

      <p class="blueprint-backend muted">存储：{{ backendLabel }}</p>
    </aside>

    <main class="blueprint-main">
      <div class="blueprint-toolbar">
        <template v-if="current">
          <input
            v-model="current.name"
            class="blueprint-name"
            title="蓝图名称"
            @change="renameCurrent"
          />
          <button class="primary" :disabled="!dirty" @click="saveNow">保存</button>
          <button @click="reloadCurrent">重新载入</button>
          <button @click="clearCanvas">清空</button>
          <button @click="canvas?.resetView()">整理视图</button>
          <button @click="compilePreview">编译预览</button>
          <button @click="exportJson">导出</button>
          <button @click="importInput?.click()">导入</button>
          <span class="muted blueprint-state">
            {{ dirty ? '未保存' : savedAt ? `已保存 ${timeLabel(savedAt)}` : '' }}
          </span>
        </template>
        <span v-else class="muted">
          {{ scene === null ? '先选择一个场景' : '新建一份蓝图开始' }}
        </span>
        <input
          ref="importInput"
          type="file"
          accept=".json,application/json"
          class="blueprint-file"
          @change="onImport"
        />
      </div>

      <div v-if="current" class="blueprint-canvas">
        <NodeCanvas
          ref="canvas"
          :key="canvasKey"
          :graph="current.graph"
          @change="onCanvasChange"
        />
      </div>
      <div v-else class="blueprint-empty muted">选择或新建一份蓝图</div>

      <CodePreview
        v-if="compiled"
        :compiled="compiled"
        :title="current?.name ?? 'blueprint'"
        :stale="compiledStale"
        @close="compiled = null"
        @focus-node="focusNode"
      />
    </main>

    <aside class="blueprint-rail blueprint-rail-right">
      <div v-if="confirmDelete" class="blueprint-confirm">
        <p>删除「{{ documents.find((item) => item.id === confirmDelete)?.name ?? confirmDelete }}」？</p>
        <div class="blueprint-confirm-actions">
          <button class="danger" @click="confirmRemove">删除</button>
          <button @click="confirmDelete = null">取消</button>
        </div>
      </div>

      <section class="blueprint-section">
        <h3>生成脚本</h3>
        <button class="small" :disabled="!current" @click="compilePreview">编译预览</button>
        <p v-if="compiled" class="muted">
          Python：{{ compileSummary }} · {{ compiled.handlerCount }} 个处理函数
        </p>
        <p v-else class="muted">编译后可以查看生成的 Python；错误会标到具体节点。</p>
      </section>

      <section class="blueprint-section">
        <h3>结构检查</h3>
        <button class="small" :disabled="!current" @click="runCheck">重新检查</button>
        <ul v-if="current">
          <li v-for="(issue, index) in issues" :key="index" :class="`issue-${issue.level}`">
            {{ issue.message }}
          </li>
          <li v-if="issues.length === 0" class="muted">没有发现问题</li>
        </ul>
        <p v-else class="muted">选中一份蓝图后检查</p>
      </section>

      <section class="blueprint-section">
        <h3>对象列表</h3>
        <button class="small" @click="loadActors">刷新对象</button>
        <p class="muted">节点里的对象/相机下拉来自当前场景；场景里新增对象后点一次刷新。</p>
      </section>

      <section class="blueprint-section">
        <h3>操作提示</h3>
        <p class="muted">
          从左侧拖入节点；拖动节点右/左侧圆点拉线。白色线是执行流，彩色线传数据。
          Delete 删除选中节点；滚轮缩放，拖动空白处平移。
        </p>
      </section>

      <p v-if="error" class="blueprint-error">{{ error }}</p>
    </aside>
  </div>
</template>
