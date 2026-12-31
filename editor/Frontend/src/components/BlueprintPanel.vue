<script setup lang="ts">
import type { PreparedDocument } from '../core/documentCommit'
import { registerSelection } from '../core/context'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { recordEdit } from '../core/operations'
import { useConflictResolver } from '../core/conflicts'
import { differences, reconcile } from '../core/reconcile'
import NodeCanvas from './NodeCanvas.vue'
import CodePreview from './CodePreview.vue'
import { CATEGORY_COLOURS, CATEGORY_LABELS, CATEGORY_ORDER } from '../blueprint/catalog'
import { createDocument as makeDocument, inspectDocument, isVariableName, normalizeImportedGraph, sanitizeVariables } from '../blueprint/documents'
import { emptyGraph, createNode } from '../blueprint/nodes/graph'
import { NODE_DEFINITIONS } from '../blueprint/nodes/definitions'
import { setSceneActors, setSceneCameras } from '../blueprint/sceneOptions'
import { createSaveQueue } from '../blueprint/saveQueue'
import { setSceneVariables } from '../blueprint/variableOptions'
import { BlueprintStore } from '../blueprint/storage'
import type { RenderDiagnostic } from '../blueprint/storage'
import type {
  BlueprintDocument,
  BlueprintGraph,
  BlueprintSummary,
  BlueprintVariable,
  BlockingIssue,
  CompiledScript,
  StorageBackend,
} from '../blueprint/types'
import { corona, on } from '../corona'

const props = defineProps<{ scene: number | null; initialDocument?: string }>()

const emit = defineEmits<{ (event: 'dirty', dirty: boolean): void }>()

const resolveConflict = useConflictResolver()
const store = new BlueprintStore()
const startType = ref('')
const needsMerge = ref(false)
const merging = ref(false)
const saves = createSaveQueue()
const documents = ref<BlueprintSummary[]>([])
const current = ref<BlueprintDocument | null>(null)
const issues = ref<BlockingIssue[]>([])
const dirty = ref(false)
const error = ref<string | null>(null)
const savedAt = ref<number | null>(null)
const saving = ref(false)
const backend = ref<StorageBackend>('local')
const canvasKey = ref(0)
const confirmDelete = ref<string | null>(null)
const knownActors = ref<Set<string>>(new Set())
const knownCameras = ref<Set<number>>(new Set())
const canvas = ref<InstanceType<typeof NodeCanvas> | null>(null)
const importInput = ref<HTMLInputElement | null>(null)
const compiled = ref<CompiledScript | null>(null)
const compiledStale = ref(false)
const serverDiagnostics = ref<RenderDiagnostic[]>([])

registerSelection('blueprint', () => {
  const doc = current.value
  if (!doc || doc.scene !== props.scene) return null
  const selected = new Set(canvas.value?.selectedIds?.() ?? [])
  return {
    documentId: doc.id, name: doc.name,
    nodeIds: [...selected],
    positions: doc.graph.nodes.filter(node => selected.has(node.id))
      .map(node => ({ id: node.id, x: node.position.x, y: node.position.y })),
    diagnostics: [
      ...issues.value.map(({ nodeId, message, level }) => ({ nodeId, message, severity: level })),
      ...(!compiledStale.value ? compiled.value?.diagnostics ?? [] : []),
      ...serverDiagnostics.value.map(({ node_id, message, severity }) =>
        ({ nodeId: node_id ?? undefined, message, severity })),
    ],
  }
})

function draftSnapshot(doc: BlueprintDocument) {
  return snapshotJson({ name: doc.name, graph: doc.graph, variables: doc.variables })
}

let baseline: ReturnType<typeof draftSnapshot> | undefined
let savedBase: ReturnType<typeof draftSnapshot> | undefined
let draftJournal = recordEdit
function recordDraft(doc: BlueprintDocument) {
  const next = draftSnapshot(doc)
  if (baseline) {
    draftJournal.group(differences(baseline, next).map(({ path, before, after }) => ({
      domain: 'blueprint', action: 'draft.edit',
      target: {
        documentId: doc.id, property: path.join('.'),
        objectId: path[0] === 'graph' && path[2] !== '$order' ? path[2] : undefined,
      }, before, after,
    })))
  }
  baseline = next
}

let saveTimer: number | null = null

const backendLabel = computed(() => {
  if (backend.value === 'signal') return '工程（blueprints/）'
  if (backend.value === 'local') return '浏览器本地存储（当前场景不在工程里）'
  return '仅本次会话（localStorage 不可用）'
})

const compileSummary = computed(() => {
  if (!compiled.value) return '未编译'
  const errors = compiled.value.diagnostics.filter((item) => item.severity === 'error').length
  if (errors > 0) return `${errors} 个错误`
  const warnings = compiled.value.diagnostics.filter((item) => item.severity === 'warning').length
  return warnings > 0 ? `通过（${warnings} 个警告）` : '通过'
})

/** 节点库：按分类分组，搜索框按标签/类型/提示过滤。 */
const paletteQuery = ref('')
const palette = computed(() => {
  const query = paletteQuery.value.trim().toLowerCase()
  return CATEGORY_ORDER.map((category) => ({
    category,
    label: CATEGORY_LABELS[category],
    colour: CATEGORY_COLOURS[category],
    nodes: NODE_DEFINITIONS.filter(
      (definition) =>
        definition.category === category &&
        (query.length === 0 ||
          definition.label.toLowerCase().includes(query) ||
          definition.type.toLowerCase().includes(query) ||
          (definition.tooltip ?? '').toLowerCase().includes(query)),
    ),
  })).filter((group) => group.nodes.length > 0)
})

/** 结构检查 + 编译诊断合成到节点 id，画布据此描边。 */
const issuesByNode = computed<Record<string, 'error' | 'warning'>>(() => {
  const map: Record<string, 'error' | 'warning'> = {}
  const consider = (nodeId: string | undefined, level: 'error' | 'warning'): void => {
    if (!nodeId || map[nodeId] === 'error') return
    map[nodeId] = level
  }
  for (const issue of issues.value) consider(issue.nodeId, issue.level)
  for (const diagnostic of compiled.value?.diagnostics ?? []) {
    consider(diagnostic.nodeId, diagnostic.severity === 'error' ? 'error' : 'warning')
  }
  // 保存被 Python 侧拒绝时带回的节点诊断（例如删了仍被引用的变量）。
  for (const diagnostic of serverDiagnostics.value) {
    consider(diagnostic.node_id ?? undefined, diagnostic.severity)
  }
  return map
})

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
  const document = current.value
  if (!document) return
  issues.value = inspectDocument(document, {
    actors: knownActors.value,
    cameras: knownCameras.value,
    variables: new Set(document.variables.map((variable) => variable.name)),
  })
}

/** 对象/相机下拉的数据源：当前场景里的对象与相机。 */
let actorRevision = 0
async function loadActors() {
  const revision = ++actorRevision
  const scene = props.scene
  if (scene === null) {
    setSceneActors([])
    setSceneCameras([])
    knownActors.value = new Set()
    knownCameras.value = new Set()
    return
  }
  try {
    const [rows, views] = await Promise.all([corona.listActors(scene), corona.listCameras(scene)])
    if (revision !== actorRevision) return
    const actors = rows.map((actor) => ({ guid: actor.guid, name: actor.name }))
    const cameras = views.map((_camera, index) => ({ index }))
    setSceneActors(actors)
    setSceneCameras(cameras)
    knownActors.value = new Set(actors.map((actor) => actor.guid))
    knownCameras.value = new Set(cameras.map((camera) => camera.index))
  } catch {
    if (revision !== actorRevision) return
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
    recordDraft(document)
    dirty.value = true
    inspect()
  } catch {
    // 画布正在销毁时读不到内容，保留文档里已有的状态。
  }
}

/** 图 → 源码。图的副本在入队前取好，防止保存途中继续编辑。 */
function snapshotJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

let committing = false
function prepareCommit(): PreparedDocument {
  const scene = props.scene
  const doc = current.value
  if (!doc || scene === null || saving.value || merging.value || needsMerge.value) {
    throw Error('请先完成蓝图保存或核对外部修改')
  }
  captureCanvas()
  const revision = store.revision(scene, doc.id)
  if (!revision) throw Error('缺少蓝图版本，已保留草稿，请单独保存蓝图')
  const submitted = draftSnapshot(doc)
  return {
    edit: { method: 'blueprint.save', id: doc.id, revision, ...submitted },
    lock() {
      clearSaveTimer()
      committing = saving.value = true
    },
    accept(result) {
      if (current.value !== doc || scene !== props.scene) return
      store.acceptRevision(scene, doc.id, result.revision)
      savedBase = submitted
      savedAt.value = doc.updated_at = result.updated_at!
      const summary = documents.value.find(item => item.id === doc.id)
      if (summary) Object.assign(summary, { name: submitted.name, updated_at: doc.updated_at })
      dirty.value = JSON.stringify(draftSnapshot(doc)) !== JSON.stringify(submitted)
      serverDiagnostics.value = []
      error.value = null
    },
    release() { committing = saving.value = false },
  }
}

async function saveToScene(scene: number): Promise<boolean> {
  if (committing) return false
  const document = current.value
  if (!document) return true
  clearSaveTimer()
  const name = document.name
  const graph = snapshotJson(document.graph)
  const variables = snapshotJson(document.variables)
  if (needsMerge.value || merging.value) {
    error.value = '请先核对蓝图的外部修改，草稿尚未保存。'
    return false
  }
  const submitted = { name, graph, variables }
  try {
    error.value = null
    serverDiagnostics.value = []
    saving.value = true
    const saved = await saves.run(document.id, () =>
      store.save(scene, document.id, { name, graph, variables }),
    )
    if (document === current.value && document.id === saved.id) {
      document.updated_at = saved.updated_at
      savedAt.value = saved.updated_at
      savedBase = submitted
      dirty.value = JSON.stringify(draftSnapshot(document)) !== JSON.stringify(submitted)
    }
    // 只更新这一条的摘要：重新 list 会把切换场景后到达的结果盖掉。
    const index = documents.value.findIndex((item) => item.id === saved.id)
    if (index >= 0) documents.value[index] = { ...documents.value[index], updated_at: saved.updated_at }
    else {
      documents.value = [...documents.value, { id: saved.id, name, updated_at: saved.updated_at }]
        .sort((left, right) => right.updated_at - left.updated_at)
    }
    if (props.scene === scene) backend.value = store.backend
    return true
  } catch (reason) {
    const failure = reason as { code?: string; details?: { blockedBy?: string } }
    if (document === current.value && failure.code === 'CONFLICT' && !failure.details?.blockedBy) {
      needsMerge.value = true
    }
    error.value = describe(reason)
    const details = (reason as { details?: { diagnostics?: RenderDiagnostic[] } }).details
    if (details?.diagnostics) serverDiagnostics.value = details.diagnostics
    return false
  } finally {
    saving.value = false
  }
}

async function saveNow(): Promise<boolean> {
  const scene = props.scene
  if (scene === null) return false
  // 没有待保存改动时不写盘：清空画布只是本地复位，空图保存会被后端拒绝。
  if (!dirty.value) return true
  captureCanvas()
  return saveToScene(scene)
}

function scheduleSave(): void {
  clearSaveTimer()
  saveTimer = window.setTimeout(() => {
    saveTimer = null
    saveNow()
  }, 600)
}

/** 切换文档、场景或离开页面前把未保存的内容落盘；返回 false 表示这次保存失败。 */
async function flush(scene: number | null = props.scene): Promise<boolean> {
  if (dirty.value && scene !== null) return saveToScene(scene)
  clearSaveTimer()
  return true
}

watch(dirty, (value) => emit('dirty', value), { immediate: true })
defineExpose({
  focusNode,
  prepareCommit,
  isDirty: () => dirty.value,
  canRefresh() {
    if (saving.value || merging.value || needsMerge.value) return false
    captureCanvas()
    return !dirty.value
  },
  isSaving: () => saving.value || merging.value,
  async prepareLeave() {
    if (merging.value || saving.value) return false
    captureCanvas()
    return await flush() && !dirty.value
  },
  saveNow,
})

// Read without advancing the write revision. Only an accepted merge can
// rebase the draft. A second external write is still caught by the host.
async function mergeExternal() {
  const doc = current.value
  const scene = props.scene
  const base = savedBase
  if (!doc || !base || scene === null || merging.value || saving.value) return
  merging.value = true
  clearSaveTimer()
  captureCanvas()
  const local = draftSnapshot(doc)
  try {
    const incoming = await store.get(scene, doc.id, true)
    if (doc !== current.value || scene !== props.scene) return
    if (!incoming?.revision) throw Error('无法读取蓝图版本，已保留草稿。')
    const remote = draftSnapshot(incoming.document)
    const resolution = reconcile(base, local, remote)
    if (incoming.source_stale && incoming.hasSource) {
      const choice = await resolveConflict({
        title: '蓝图生成脚本已在外部修改', subject: doc.name,
        fields: [{ path: [doc.id + '.py'], before: '外部修改的脚本', after: '从蓝图重新生成' }],
        allowRemote: false, cancelHint: '继续后，下次保存将替换外部脚本。取消会保留脚本和草稿。',
      })
      if (choice !== 'local' || doc !== current.value) return
    }
    let merged = resolution.merged
    if (resolution.conflicts.length) {
      const choice = await resolveConflict({
        title: '蓝图有重叠修改', subject: doc.name, fields: resolution.conflicts,
        allowRemote: true, cancelHint: '选择仅应用于冲突项。取消将保留原草稿。',
      })
      if (choice === 'cancel') return
      if (choice === 'remote') merged = reconcile(base, remote, local).merged
    }
    if (doc !== current.value || scene !== props.scene) return
    captureCanvas()
    if (JSON.stringify(local) !== JSON.stringify(draftSnapshot(doc))) {
      throw Error('蓝图草稿已更新，请重新核对外部修改。')
    }
    const ids = new Set(merged.graph.nodes.map(node => node.id))
    if (merged.graph.edges.some(edge => !ids.has(edge.source) || !ids.has(edge.target))) {
      throw Error('合并会留下指向已删除节点的连线，已保留原草稿，请先调整连线。')
    }
    store.acceptRevision(scene, doc.id, incoming.revision)
    Object.assign(doc, snapshotJson(merged), { updated_at: incoming.document.updated_at })
    savedBase = snapshotJson(remote)
    baseline = draftSnapshot(doc)
    needsMerge.value = false
    dirty.value = incoming.source_stale || JSON.stringify(merged) !== JSON.stringify(remote)
    savedAt.value = doc.updated_at
    error.value = null
    serverDiagnostics.value = []
    compiled.value = null
    canvasKey.value++
    inspect()
    syncVariables()
    draftJournal({ domain: 'blueprint', action: 'draft.merge', target: { documentId: doc.id },
      after: resolution.conflicts.map(field => field.path) })
  } catch (reason) {
    if (doc === current.value) error.value = describe(reason)
  } finally {
    merging.value = false
  }
}

/** 缺失的生成模块可重建，已有外部改动需要先核对。 */
async function healStale(scene: number, document: BlueprintDocument): Promise<void> {
  if (current.value?.id !== document.id) return
  await saveToScene(scene)
}

async function selectDocument(id: string, options: { discard?: boolean } = {}): Promise<void> {
  const scene = props.scene
  if (scene === null) return
  if (options.discard) {
    // 「重新载入」：丢掉画布上的改动，直接读回存储里的版本。
    clearSaveTimer()
    dirty.value = false
  } else {
    captureCanvas()
    // 保存失败就不切走：切走会丢掉这次编辑，而且没有任何重试入口。
    if (!(await flush())) return
  }
  let loaded: Awaited<ReturnType<BlueprintStore['get']>> = null
  try {
    loaded = await store.get(scene, id)
  } catch (reason) {
    error.value = describe(reason)
    return
  }
  if (!loaded) {
    error.value = `蓝图 ${id} 读取失败`
    return
  }
  backend.value = store.backend
  if (scene !== props.scene) return
  draftJournal = recordEdit
  savedBase = baseline = draftSnapshot(loaded.document)
  needsMerge.value = loaded.source_stale && !!loaded.hasSource
  error.value = needsMerge.value ? '生成脚本在外部被修改，请先核对。' : null
  serverDiagnostics.value = []
  current.value = loaded.document
  dirty.value = false
  savedAt.value = loaded.document.updated_at
  compiled.value = null
  compiledStale.value = false
  inspect()
  // 强制重建画布，把载入的图放到新的工作区上。
  canvasKey.value += 1
  if (loaded.source_stale && !needsMerge.value) void healStale(scene, loaded.document)
}

async function reload(preferredId?: string): Promise<void> {
  const scene = props.scene
  if (scene === null) {
    documents.value = []
    current.value = null
    issues.value = []
    dirty.value = false
    return
  }
  try {
    if (!startType.value) {
      startType.value = await store.loadCatalog()
      error.value = null
    }
    if (props.scene !== scene) return
    documents.value = await store.list(scene)
    // 场景已经切走：这份列表属于上一个场景，落地会盖掉新场景的结果。
    if (props.scene !== scene) return
    backend.value = store.backend
  } catch (reason) {
    error.value = describe(reason)
    documents.value = []
    return
  }
  loadActors()
  // 当前文档属于别的场景时不能沿用它的 id，否则会去新场景里找一个不存在的文档。
  const currentId = current.value?.id
  const keepCurrent = currentId !== undefined && documents.value.some((item) => item.id === currentId)
  const target = documents.value.find(item => item.id === preferredId)?.id ?? (keepCurrent ? currentId : undefined) ?? documents.value[0]?.id
  if (target) void selectDocument(target)
  else {
    current.value = null
    issues.value = []
    dirty.value = false
    savedAt.value = null
  }
}

async function createNew(): Promise<void> {
  const scene = props.scene
  if (scene === null) return
  captureCanvas()
  if (!(await flush())) return
  try {
    error.value = null
    const document = makeDocument(scene, documents.value)
    // 蓝图没有事件节点就无法编译（保存会被 Python 侧拒绝）；新蓝图先放一个
    // 「当游戏开始」，用户可以直接接动作，也能立刻保存成功。
    const start = createNode(startType.value, { x: 80, y: 120 })
    if (start) document.graph.nodes.push(start)
    const record = recordEdit
    await store.save(scene, document.id, {
      name: document.name,
      graph: document.graph,
      variables: document.variables,
    })
    record({ domain: 'blueprint', action: 'draft.create', target: { documentId: document.id },
      after: document.name })
    await reload(document.id)
  } catch (reason) {
    error.value = describe(reason)
  }
}

function onCanvasChange(graph: BlueprintGraph): void {
  const document = current.value
  if (!document) return
  document.graph = graph
  recordDraft(document)
  dirty.value = true
  if (compiled.value) compiledStale.value = true
  inspect()
  scheduleSave()
}

function renameCurrent(): void {
  if (!current.value) return
  recordDraft(current.value)
  dirty.value = true
  if (compiled.value) compiledStale.value = true
  scheduleSave()
}

/** 变量名变了要同步节点的下拉选项，改名还要改写引用它的节点字段。 */
function syncVariables(): void {
  setSceneVariables(current.value?.variables.map((variable) => variable.name) ?? [])
}

function markEdited(): void {
  if (current.value) recordDraft(current.value)
  dirty.value = true
  if (compiled.value) compiledStale.value = true
  inspect()
  syncVariables()
  scheduleSave()
}

function addVariable(): void {
  const document = current.value
  if (!document) return
  let index = 1
  while (document.variables.some((variable) => variable.name === `变量${index}`)) index += 1
  document.variables.push({ name: `变量${index}`, value: 0, type: 'number' })
  markEdited()
}

function renameVariable(variable: BlueprintVariable, event: Event): void {
  const document = current.value
  const input = event.target as HTMLInputElement
  const next = input.value.trim()
  if (!document || next === variable.name) return
  if (!isVariableName(next) || document.variables.some((item) => item.name === next)) {
    error.value = `变量名「${next}」无效、是关键字或已存在`
    input.value = variable.name
    return
  }
  const previous = variable.name
  variable.name = next
  for (const node of document.graph.nodes) {
    if (node.fields.VAR === previous) node.fields.VAR = next
  }
  error.value = null
  // 节点内部存的是字段副本，改名后重建画布才能看到新的下拉值。
  canvasKey.value += 1
  markEdited()
}

function setVariableType(variable: BlueprintVariable, event: Event): void {
  const kind = (event.target as HTMLSelectElement).value
  variable.type = kind === 'text' || kind === 'bool' ? kind : 'number'
  variable.value = variable.type === 'text' ? '' : variable.type === 'bool' ? false : 0
  markEdited()
}

function setVariableValue(variable: BlueprintVariable, event: Event): void {
  const raw = (event.target as HTMLInputElement).value
  if (variable.type === 'number') variable.value = Number(raw) || 0
  else if (variable.type === 'bool') variable.value = raw === 'true'
  else variable.value = raw
  markEdited()
}

function removeVariable(variable: BlueprintVariable): void {
  const document = current.value
  if (!document) return
  // 不强制：仍被节点引用时，结构检查会把那些节点标成红色错误。
  document.variables = document.variables.filter((item) => item.name !== variable.name)
  markEdited()
}

async function compilePreview(): Promise<void> {
  const document = current.value
  const scene = props.scene
  if (!document || scene === null) return
  const record = draftJournal
  const target = { documentId: document.id }
  const source = JSON.stringify(draftSnapshot(document))
  // 代码面板会改变画布高度：先记住视图中心，展开后把画面放回原处。
  canvas.value?.captureCenter()
  try {
    error.value = null
    const rendered = await store.render(scene, {
      id: document.id,
      name: document.name,
      graph: document.graph,
      variables: document.variables,
    })
    record({ domain: 'blueprint', action: 'compile.preview', target,
      after: { ok: rendered.ok, diagnostics: rendered.diagnostics } })
    if (document !== current.value || props.scene !== scene) return
    compiled.value = {
      source: rendered.source,
      diagnostics: rendered.diagnostics.map((item) => ({
        severity: item.severity,
        message: item.message,
        nodeId: item.node_id ?? undefined,
      })),
      lineMap: rendered.line_map.map((entry) => ({ line: entry.line, nodeId: entry.node_id })),
      ok: rendered.ok,
      handlerCount: rendered.handler_count,
    }
    compiledStale.value = source !== JSON.stringify(draftSnapshot(document))
  } catch (reason) {
    record({ domain: 'blueprint', action: 'compile.error', target, after: describe(reason) })
    if (document !== current.value || props.scene !== scene) return
    error.value = `编译失败：${describe(reason)}`
  }
  void canvas.value?.restoreCenter()
}

function closeCompiled(): void {
  canvas.value?.captureCenter()
  compiled.value = null
  void canvas.value?.restoreCenter()
}

async function focusNode(nodeId: string): Promise<void> {
  // 诊断跳转后收起代码面板，让用户直接看到被定位的节点。
  canvas.value?.captureCenter()
  compiled.value = null
  await canvas.value?.restoreCenter()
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
  // 只清空画布，不自动保存：空图没有事件节点，保存会被 Python 侧拒绝。
  // 也不把它当成待保存改动——切走时从磁盘原样载回，避免用空图覆盖文件。
  clearSaveTimer()
  document.graph = emptyGraph()
  recordDraft(document)
  dirty.value = false
  savedAt.value = null
  if (compiled.value) compiledStale.value = true
  inspect()
  canvasKey.value += 1
}

function runCheck(): void {
  inspect()
}

function requestDelete(id: string): void {
  confirmDelete.value = id
}

async function confirmRemove(): Promise<void> {
  const scene = props.scene
  const id = confirmDelete.value
  confirmDelete.value = null
  if (scene === null || id === null) return
  // 删除被拒绝时保留编辑状态，避免下次切换时丢失草稿。
  if (current.value?.id !== id && !await flush()) return
  clearSaveTimer()
  try {
    await store.remove(scene, id)
    if (current.value?.id === id) {
      current.value = null
      dirty.value = false
    }
    await reload()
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
    variables: document.variables,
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
    .then(async (text) => {
      const parsed: unknown = JSON.parse(text)
      const graph = normalizeImportedGraph(parsed)
      if (!graph) throw new Error('文件里没有可用的节点图数据')
      const payload = isRecord(parsed) ? parsed : {}
      const baseName = typeof payload.name === 'string' && payload.name.length > 0
        ? `${payload.name}（导入）`
        : undefined
      captureCanvas()
      if (!(await flush())) throw new Error('当前蓝图保存失败，已取消导入')
      const document = makeDocument(scene, documents.value)
      const name = baseName ?? document.name
      const variables = sanitizeVariables(payload.variables)
      await store.save(scene, document.id, { name, graph, variables })
      await reload(document.id)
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

let refreshTimer: number | null = null
let stopSceneEvents: (() => void) | null = null

onMounted(() => {
  void reload(props.initialDocument)
  // 场景里增删对象后自动刷新下拉，不用再手动点"刷新对象"。
  stopSceneEvents = on('scene.changed', change => {
    if (props.scene === null || change && (change.scene !== props.scene ||
        !change.reset && !change.fields.some(([, field]) => field === 'name'))) return
    if (refreshTimer !== null) window.clearTimeout(refreshTimer)
    refreshTimer = window.setTimeout(() => {
      refreshTimer = null
      loadActors()
    }, 200)
  })
})

watch(
  () => current.value?.variables.map((variable) => `${variable.name}:${variable.type}`).join('|') ?? '',
  () => syncVariables(),
)

onBeforeUnmount(() => {
  stopSceneEvents?.()
  if (refreshTimer !== null) window.clearTimeout(refreshTimer)
  captureCanvas()
  flush()
})

watch(
  () => props.scene,
  (next, previous) => {
    // 场景切换后 props.scene 已经是新值：旧场景的未保存内容必须写回旧场景。
    captureCanvas()
    void flush(previous ?? null).then(() => reload())
  },
)
</script>

<template>
  <div class="bp">
    <aside class="bp__left">
      <div class="dock__head">
        <span>蓝图</span>
        <span class="dock__actions">
          <button class="icon-btn" data-action="new-blueprint" title="新建蓝图" :disabled="scene === null || !startType" @click="createNew">＋</button>
        </span>
      </div>
      <div class="bp__docs">
        <div
          v-for="document in documents"
          :key="document.id"
          class="row"
          :class="{ 'row--selected': document.id === current?.id }"
          @click="selectDocument(document.id)"
        >
          <span class="row__name">{{ document.name }}</span>
          <span class="row__meta">{{ timeLabel(document.updated_at) }}</span>
          <button class="icon-btn" title="删除蓝图" @click.stop="requestDelete(document.id)">×</button>
        </div>
        <p v-if="documents.length === 0" class="empty">
          {{ scene === null ? '先在左侧选择一个场景' : '这个场景还没有蓝图' }}
        </p>
      </div>

      <div class="bp__palette">
        <div class="bp__palette-title">节点库</div>
        <input v-model="paletteQuery" class="input bp__search" placeholder="搜索节点" />
        <button v-if="!startType && error" class="btn" @click="reload()">重试加载节点库</button>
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

      <p class="hint bp__backend">存储：{{ backendLabel }}</p>
    </aside>

    <main class="bp__main" :class="{ 'bp__main--code': compiled }">
      <div class="bp__toolbar">
        <template v-if="current">
          <input
            v-model="current.name"
            class="input bp__name"
            title="蓝图名称"
            @change="renameCurrent"
          />
          <button v-if="needsMerge" class="btn btn--primary" :disabled="merging || saving" @click="mergeExternal">核对外部修改</button>
          <button v-else class="btn btn--primary" :disabled="!dirty || saving" @click="saveNow">保存</button>
          <button class="btn" @click="reloadCurrent">重新载入</button>
          <button class="btn" @click="clearCanvas">清空</button>
          <button class="btn" @click="canvas?.resetView()">整理视图</button>
          <button class="btn" data-action="compile" @click="compilePreview">编译预览</button>
          <button class="btn" @click="exportJson">导出</button>
          <button class="btn" :disabled="!startType" @click="importInput?.click()">导入</button>
          <span class="hint bp__state">
            {{ saving ? '保存中…' : dirty ? '未保存' : savedAt ? `已保存 ${timeLabel(savedAt)}` : '' }}
          </span>
        </template>
        <span v-else class="hint">
          {{ scene === null ? '先选择一个场景' : '新建一份蓝图开始' }}
        </span>
        <input
          ref="importInput"
          type="file"
          accept=".json,application/json"
          class="bp__file"
          @change="onImport"
        />
      </div>

      <div class="bp__canvas">
        <NodeCanvas
          v-if="current"
          ref="canvas"
          :key="canvasKey"
          :graph="current.graph"
          :issues="issuesByNode"
          @change="onCanvasChange"
        />
        <div v-else class="bp__empty">选择或新建一份蓝图</div>
      </div>

      <CodePreview
        v-if="compiled"
        :compiled="compiled"
        :title="current?.name ?? 'blueprint'"
        :stale="compiledStale"
        @close="closeCompiled"
        @focus-node="focusNode"
      />
    </main>

    <aside class="bp__right">
      <div v-if="confirmDelete" class="confirm">
        <p>删除「{{ documents.find((item) => item.id === confirmDelete)?.name ?? confirmDelete }}」？</p>
        <div class="confirm__actions">
          <button class="btn btn--danger" @click="confirmRemove">删除</button>
          <button class="btn" @click="confirmDelete = null">取消</button>
        </div>
      </div>

      <section class="section">
        <div class="section__title">生成脚本</div>
        <div class="actions">
          <button class="btn btn--small" :disabled="!current" @click="compilePreview">编译预览</button>
        </div>
        <p v-if="compiled" class="hint">
          Python：{{ compileSummary }} · {{ compiled.handlerCount }} 个处理函数
        </p>
        <p v-else class="hint">编译后可以查看生成的 Python；错误会标到具体节点。</p>
      </section>

      <section class="section">
        <div class="section__title">变量</div>
        <div class="actions">
          <button class="btn btn--small" :disabled="!current" @click="addVariable">新建变量</button>
        </div>
        <div v-for="variable in current?.variables ?? []" :key="variable.name" class="bp-var-row">
          <input
            class="input bp-var-name"
            :value="variable.name"
            title="变量名（Python 标识符）"
            @change="renameVariable(variable, $event)"
          />
          <select
            class="bp-var-type"
            :value="variable.type"
            @change="setVariableType(variable, $event)"
          >
            <option value="number">数字</option>
            <option value="text">文本</option>
            <option value="bool">真假</option>
          </select>
          <select
            v-if="variable.type === 'bool'"
            class="bp-var-value"
            :value="String(variable.value)"
            @change="setVariableValue(variable, $event)"
          >
            <option value="true">真</option>
            <option value="false">假</option>
          </select>
          <input
            v-else
            class="input bp-var-value"
            :type="variable.type === 'number' ? 'number' : 'text'"
            :value="String(variable.value)"
            title="初始值"
            @change="setVariableValue(variable, $event)"
          />
          <button class="icon-btn" title="删除变量" @click="removeVariable(variable)">×</button>
        </div>
        <p v-if="current && current.variables.length === 0" class="hint">
          还没有变量；变量会变成生成脚本里的全局变量。
        </p>
        <p v-if="!current" class="hint">选中一份蓝图后编辑</p>
      </section>

      <section class="section">
        <div class="section__title">结构检查</div>
        <div class="actions">
          <button class="btn btn--small" :disabled="!current" @click="runCheck">重新检查</button>
        </div>
        <ul v-if="current" class="check-list">
          <li
            v-for="(issue, index) in issues"
            :key="index"
            class="issue-line"
            :class="`issue-line--${issue.level}`"
          >
            {{ issue.message }}
          </li>
          <li v-if="issues.length === 0" class="hint">没有发现问题</li>
        </ul>
        <p v-else class="hint">选中一份蓝图后检查</p>
      </section>

      <section class="section">
        <div class="section__title">对象列表</div>
        <div class="actions">
          <button class="btn btn--small" @click="loadActors">刷新对象</button>
        </div>
        <p class="hint">节点里的对象/相机下拉来自当前场景；场景里新增对象后点一次刷新。</p>
      </section>

      <section class="section">
        <div class="section__title">操作提示</div>
        <p class="hint">
          从左侧拖入节点；拖动节点右/左侧圆点拉线。白色线是执行流，彩色线传数据。
          Delete 删除选中节点；滚轮缩放，拖动空白处平移。
        </p>
      </section>

      <p v-if="error" class="banner">{{ error }}</p>
    </aside>
  </div>
</template>
