<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import AssistantPanel from './components/AssistantPanel.vue'
import ExportPanel from './components/ExportPanel.vue'
import { diagnosticHint } from './core/assistant'
import TaskPanel from './edu/TaskPanel.vue'
import { progressFor, type Progress } from './edu/progress'
import { provideAgentTasks } from './core/agentTasks'
import { provideAgentContext } from './core/agentContext'
import type { Lesson } from './edu/lessons'
import { useGuideTarget } from './edu/guideTarget'
import ConflictDialog from './components/ConflictDialog.vue'
import { onEditBlocked, rpcReady } from './editorRpc'
import { provideConflicts } from './core/conflicts'
import { provideEditorContext } from './core/context'
import { continuousEdit } from './core/continuousEdit'
import { bindJournal, mcpChanging, mcpOnline, mcpState, recordEdit } from './core/operations'
import { watchUpdates, type Surface, type Update } from './core/collaboration'
import { commitDocuments, type PreparedDocument } from './core/documentCommit'
import { createSceneHistory } from './core/sceneHistory'
import { useModelImport } from './useModelImport'
import AssetPanel from './components/AssetPanel.vue'
import AnimationPanel from './components/AnimationPanel.vue'
import AudioPanel from './components/AudioPanel.vue'
import CameraPanel from './components/CameraPanel.vue'
import EnvironmentPanel from './components/EnvironmentPanel.vue'
import MaterialPanel from './components/MaterialPanel.vue'
import ProjectBar from './components/ProjectBar.vue'
import PropertiesPanel from './components/PropertiesPanel.vue'
import StartPage from './components/StartPage.vue'
import UiEditorPanel from './components/UiEditorPanel.vue'
import { bridgeAvailable, corona, on, pickPath, play, type ActorSummary, type PlayState, project } from './corona'
import { resumeTarget } from './ui/resume'
import { describeError } from './ui/errors'
import { createDebouncedRefresh } from './ui/invalidation'
import { followScene, isLocalWrite, reflection } from './reflection'
import { useActorStatusPolling } from './ui/useActorStatusPolling'
import ViewportGizmo from './components/ViewportGizmo.vue'
import { boundsCenter, worldCenter } from './ui/gizmo'
import { createViewportCamera } from './ui/viewportCamera'
import { assetStateLabel, viewModeLabel, type ViewMode } from './ui/labels'
import { pruneSelection } from './ui/lists'
import { actorDescWithBody } from './sceneDesc'

// 蓝图（节点图）只在需要时加载：默认的场景模式不必背画布代码。
const BlueprintPanel = defineAsyncComponent(() => import('./components/BlueprintPanel.vue'))

// ---- 模式切换 -------------------------------------------------------------
// 模式只存在内存/会话里：写 URL hash 会触发 CEF 的同文档导航，
// 叠加整页换层会让引擎丢掉场景图层（实测蓝图↔场景往返后视口变黑）。
function storedMode(): ViewMode | null {
  try {
    const value = sessionStorage.getItem('corona.mode')
    return value === 'scene' || value === 'blueprint' || value === 'ui' ? value : null
  } catch {
    return null
  }
}

const mode = ref<ViewMode>(
  storedMode() ?? (window.location.hash.replace('#', '') === 'blueprint' ? 'blueprint' : 'scene'),
)

type PropertyTab = 'camera' | 'environment' | 'audio' | 'assets' | 'actor' | 'animation'
const propertyTab = ref<PropertyTab>('camera')

async function switchMode(next: ViewMode) {
  if (mode.value === 'blueprint' && next !== 'blueprint' && blueprintPanel.value) {
    const panel = blueprintPanel.value
    if (!await panel.prepareLeave() || panel !== blueprintPanel.value) return false
  }
  setMode(next)
  return true
}

function setMode(next: ViewMode) {
  if (mode.value === next) return
  if (next !== 'blueprint') preferredBlueprint.value = undefined
  mode.value = next
  pressed.clear()
  dragMode = null
  try {
    sessionStorage.setItem('corona.mode', next)
  } catch {
    // 隐私模式禁用存储时只保留内存状态。
  }
}

const actors = ref<ActorSummary[]>([])
const sceneId = ref<number | null>(null)
const selectedActor = ref<number | null>(null)
const confirmActorDelete = ref(false)
const deletingActor = ref(false)
const deleteTarget = computed(() => actors.value.find(item => item.id === selectedActor.value))
const error = ref<string | null>(null)
const started = ref(false)
const statusText = ref('')
const statusTone = ref<'info' | 'success' | 'error'>('info')
const projectBar = ref<{ save: (quiet?: boolean) => Promise<boolean> } | null>(null)
const blueprintPanel = ref<{ focusNode: (id: string) => Promise<void>; prepareCommit: () => PreparedDocument; canRefresh: () => boolean; isDirty: () => boolean; prepareLeave: () => Promise<boolean>; isSaving: () => boolean; saveNow: () => Promise<boolean> } | null>(null)
const uiPanel = ref<{ prepareCommit: () => PreparedDocument; canRefresh: () => boolean; refresh: () => Promise<void>; isSaving: () => boolean; saveNow: () => Promise<boolean> } | null>(null)
const uiDirty = ref(false)
const projectEpoch = ref(0)
const pendingCameraEdits = ref(0)
const cameraPanel = ref<{ refresh: () => void; reload: () => Promise<void> } | null>(null)
const environmentPanel = ref<InstanceType<typeof EnvironmentPanel> | null>(null)
const projectOpen = ref(false)
const { active: conflict, choose: chooseConflict, cancelAll: cancelConflicts, review } = provideConflicts()
const stopBlocked = onEditBlocked(message => {
  if (conflict.value?.blocked || !projectOpen.value) return
  void review({ blocked: true, title: '编辑目标已被占用', subject: message, fields: [],
    allowRemote: false, cancelHint: '本次写入已停止。对方结束编辑后，请核对最新值再重试。' })
})
onBeforeUnmount(stopBlocked)
watch(conflict, value => {
  if (value) pressed.clear()
})
const sceneHistory = createSceneHistory()
function markFootChanged(id: number) {
  const actor = actors.value.find(item => item.id === id)
  if (actor) sceneHistory.disableRestore(actor.guid)
  markSceneDirty()
}
const historyBusy = ref(false)
const gizmoBusy = ref(false)
const propertyEpoch = ref(0)
const blueprintEpoch = ref(0)
const preferredBlueprint = ref<string>()
const propertyPanel = ref<InstanceType<typeof PropertiesPanel> | null>(null)
const materialPanel = ref<InstanceType<typeof MaterialPanel> | null>(null)
const agentUndo = ref<{ id: string; label: string }>()
const pendingRefresh = new Set<Surface>()
const progress = ref<Progress>()
const taskPanel = ref<InstanceType<typeof TaskPanel> | null>(null)
watch(projectEpoch, () => { progress.value = undefined }, { flush: 'sync' })
let refreshTimer = 0

function refreshExternal() {
  window.clearTimeout(refreshTimer)
  if (!pendingRefresh.size) return
  const focused = document.activeElement?.matches('input,textarea,select,[contenteditable=true]')
  if (!focused && !gizmoBusy.value && !historyBusy.value && !conflict.value && !playing.value && !playBusy.value) {
    if (pendingRefresh.has('ui') && !uiDirty.value && uiPanel.value?.canRefresh()) {
      pendingRefresh.delete('ui')
      void uiPanel.value.refresh()
    }
    if (pendingRefresh.has('blueprint') && !blueprintDirty.value &&
        (mode.value !== 'blueprint' || blueprintPanel.value?.canRefresh())) {
      pendingRefresh.delete('blueprint')
      if (mode.value === 'blueprint') {
        preferredBlueprint.value = editorContext.value.blueprint?.documentId
        blueprintEpoch.value++
      }
    }
    if (pendingRefresh.has('scene') && !pendingCameraEdits.value && !environmentPanel.value?.pending &&
        !propertyPanel.value?.isWriting() && !materialPanel.value?.isWriting()) {
      pendingRefresh.delete('scene')
      void refreshActors()
      propertyEpoch.value++
      cameraPanel.value?.refresh()
      syncView()
      void environmentPanel.value?.reload()
    }
  }
  if (pendingRefresh.size) refreshTimer = window.setTimeout(refreshExternal, 800)
}

function receiveUpdates(updates: Update[]) {
  for (const update of updates) {
    for (const domain of update.domains) pendingRefresh.add(domain)
    if (update.domains.has('blueprint') || update.domains.has('ui')) {
      agentUndo.value = update.undoId ? { id: update.undoId, label: update.label } : undefined
    }
  }
  const names = [...new Set(updates.map(item => item.label))]
  const remoteLabel = names.slice(0, 2).join('、') + (names.length > 2 ? ' 等' : '')
  const labels = { ui: '界面', blueprint: '蓝图', scene: '场景' }
  const surfaces = [...pendingRefresh].map(domain => labels[domain]).join('、')
  refreshExternal()
  onStatus({ tone: 'info', text: remoteLabel + ' 更新了' + surfaces +
    (pendingRefresh.size ? '，保留当前编辑，结束编辑后刷新' : '') })
}

watch([projectOpen, sceneId, projectEpoch], ([open, scene], _, cleanup) => {
  if (!open || scene === null) return
  const journal = recordEdit
  void journal.startupWarning.then(text => {
    if (text && recordEdit === journal) onStatus({ tone: 'info', text })
  })
  const stop = watchUpdates(journal, scene, updates => {
    if (recordEdit === journal) receiveUpdates(updates)
  }, (local, rows) => {
    void project.current().then(value => {
      const current = value as { project_path?: string; scene?: number } | null
      if (recordEdit !== journal || current?.scene !== scene || !current.project_path) return
      progress.value = progressFor(current.project_path, local, rows, journal)
    }).catch(reason => console.warn('Cannot restore tutorial progress', reason))
  })
  cleanup(() => {
    stop()
    progress.value = undefined
    window.clearTimeout(refreshTimer)
    pendingRefresh.clear()
    preferredBlueprint.value = undefined
    agentUndo.value = undefined
  })
}, { flush: 'post' })

watch([projectOpen, sceneId, projectEpoch], ([open, scene]) => {
  cancelConflicts()
  sceneHistory.clear()
  bindJournal(scene, open)
}, { flush: 'sync' })
const playing = ref(false)
const playBusy = ref(false)
let pendingPlayStart: { sceneClosed: boolean } | null = null
const playPhase = ref('idle')
let projectOpenBeforePlay = false
let playPollBusy = false
let playEpoch = 0
let actorGuidBeforePlay: string | null = null
let propertyTabBeforePlay: PropertyTab = 'camera'
const sceneDirty = ref(false)
const sceneEditRevision = ref(0)
const blueprintDirty = ref(false)
const editingDirty = computed(() => pendingCameraEdits.value > 0 || environmentPanel.value?.pending ||
  sceneDirty.value || blueprintDirty.value || uiDirty.value)
const editorContext = provideEditorContext(() => {
  const actor = actors.value.find(item => item.id === selectedActor.value)
  return {
    sceneId: sceneId.value, projectEpoch: projectEpoch.value, projectOpen: projectOpen.value,
    mode: mode.value, playing: playing.value, dirty: !!editingDirty.value,
    panel: mode.value === 'scene' ? propertyTab.value : mode.value,
    actor: actor ? { id: actor.id, guid: actor.guid, name: actor.name, visible: actor.visible, position: actor.transform?.position } : null,
    error: error.value,
  }
})
const readAgentContext = provideAgentContext(editorContext,
  () => teaching.value ? taskPanel.value?.snapshot() ?? null : null, () => [...pendingRefresh])
const { run: runAgentTask, busy: agentBusy } = provideAgentTasks({
  review, history: sceneHistory,
  ready(task, surfaces) {
    if (gizmoBusy.value || (!projectOpen.value && (surfaces.size !== 1 || !surfaces.has('scene'))) || playing.value || playBusy.value || historyBusy.value || savingAll.value ||
        task.projectEpoch !== projectEpoch.value || task.sceneId !== sceneId.value || conflict.value ||
        [...surfaces].some(surface => pendingRefresh.has(surface))) return false
    if (surfaces.has('scene') && (deletingActor.value || importingActor.value ||
      propertyPanel.value?.isWriting() || materialPanel.value?.isWriting())) return false
    if (surfaces.has('ui') && !uiPanel.value?.canRefresh()) return false
    return !surfaces.has('blueprint') || mode.value !== 'blueprint' || !!blueprintPanel.value?.canRefresh()
  },
  applied(surfaces, transactionId) {
    if (surfaces.has('scene')) markSceneDirty()
    if (transactionId && (surfaces.has('ui') || surfaces.has('blueprint'))) agentUndo.value = { id: transactionId, label: '本次任务' }
    for (const surface of surfaces) pendingRefresh.add(surface)
    refreshExternal()
    onStatus({ tone: 'success', text: surfaces.has('scene') ? '已应用场景修改' : '已提交文档事务' })
  },
})
defineExpose({ editorContext, readAgentContext, runAgentTask })
let lastSceneEdit = 0
let autoSaveBusy = false
const AUTOSAVE_IDLE_MS = 4000
const AUTOSAVE_TICK_MS = 2000
const importingActor = ref(false)
const { run: importActor, status: importStatus, cancel: cancelImport, cancellable: canCancelImport } =
  useModelImport(() => sceneId.value)
watch(projectEpoch, cancelImport, { flush: 'sync' })
const menuOpen = ref(false)
const teaching = ref(false)
const drawer = ref<'chat' | 'package' | null>(null)
const question = ref('')
const dismissed = ref('')
const lastFault = ref('')
const repetitions = ref(0)
const blueprintIssue = computed(() => editorContext.value.blueprint?.diagnostics.find(item => item.severity === 'error'))
const reminder = computed(() => blueprintIssue.value?.message || lastFault.value)
function openAssistant(text = '') {
  question.value = text
  drawer.value = 'chat'
}
function showLesson() {
  drawer.value = null
  teaching.value = true
  void taskPanel.value?.locate()
}
function reportFault(text: string) {
  if (!projectOpen.value || !text) return
  repetitions.value = lastFault.value === text ? repetitions.value + 1 : 1
  lastFault.value = text
  recordEdit({ domain: 'project', action: 'editor.error', target: { documentId: sceneId.value ?? 'project' },
    after: { message: text.slice(0, 800), surface: mode.value } })
}
watch(error, value => { if (value) reportFault(value) })
watch(projectEpoch, () => { drawer.value = null; dismissed.value = ''; lastFault.value = ''; repetitions.value = 0 })
watch(playing, active => { if (active) drawer.value = null })

const guide = useGuideTarget()
watch([projectEpoch, playing, teaching, mode], () => guide.clear(), { flush: 'sync' })
watch(projectEpoch, () => { teaching.value = false })

async function locateLesson(lesson: Lesson): Promise<string> {
  const epoch = projectEpoch.value
  if (!await switchMode(lesson.mode)) return '请先处理未保存的蓝图修改。'
  if (epoch !== projectEpoch.value || !teaching.value || playing.value) return ''
  if (lesson.requiresActor) {
    propertyTab.value = 'actor'
    if (selectedActor.value === null) {
      if (!actors.value.length) {
        await guide.reveal('[data-action="new-actor"]')
        return '请先新建一个物体，再定位位置属性。'
      }
      selectActor(actors.value[0].id)
    }
  }
  await nextTick()
  if (epoch !== projectEpoch.value || mode.value !== lesson.mode || !teaching.value) return ''
  if (await guide.reveal(lesson.selector)) return ''
  return lesson.mode === 'blueprint' ? '请先选择或创建蓝图。' : '暂时找不到控件，请检查当前选择。'
}
const outliner = ref<HTMLElement | null>(null)
const inspector = ref<HTMLElement | null>(null)
const PANEL_ITEMS = [
  { kind: 'outliner', label: '场景树' },
  { kind: 'actor', label: 'Actor' },
  { kind: 'camera', label: '相机' },
  { kind: 'environment', label: '环境' },
  { kind: 'audio', label: '音频' },
  { kind: 'assets', label: '资产' },
  { kind: 'animation', label: '动画' },
] as const
// ---- 相机视角 -------------------------------------------------------------
// 相机自身旋转（原地 360° 看四周），不绕场景原点公转。
// 右键拖动 = 转头，中键拖动 = 平移相机，滚轮 = 前后推拉，F = 聚焦选中对象。
type Vec3 = [number, number, number]

const view = reactive({
  up: [0, 1, 0] as Vec3, mirrored: false, near: 0.001, far: Infinity,
  position: [2.5, 1.5, -3.5] as Vec3,
  yaw: -0.4636, // atan2(forward.x, forward.z)，与默认朝向 (-0.5, -0.25, 1) 对齐
  pitch: -0.22,
  fov: 60,
})
const gizmoCamera = computed(() => ({ position: view.position, forward: viewDirection(), up: view.up,
  fov: view.fov, mirrored: view.mirrored, near: view.near, far: view.far }))
type DragMode = 'look' | null
let dragMode: DragMode = null
const horizontalSign = computed(() => view.mirrored ? -1 : 1)
let lastX = 0
let lastY = 0
let applyFrame = 0
let pendingZoom = false

// WASD 前后左右、QE 上下（按键状态由 rAF 循环消费）。
const pressed = new Set<string>()
const defaultMoveSpeed = 3.5 // 单位/秒
const moveSpeed = ref(defaultMoveSpeed)
let moveFrame = 0
let lastMoveTime = 0

function viewDirection(): Vec3 {
  const cp = Math.cos(view.pitch)
  return [cp * Math.sin(view.yaw), Math.sin(view.pitch), cp * Math.cos(view.yaw)]
}

function viewBasis(): { forward: Vec3; right: Vec3; up: Vec3 } {
  const forward = viewDirection()
  // right = forward × worldUp
  const right: Vec3 = [-forward[2], 0, forward[0]]
  const rightLength = Math.hypot(right[0], right[1], right[2]) || 1
  right[0] /= rightLength
  right[2] /= rightLength
  // up = right × forward
  const up: Vec3 = [
    right[1] * forward[2] - right[2] * forward[1],
    right[2] * forward[0] - right[0] * forward[2],
    right[0] * forward[1] - right[1] * forward[0],
  ]
  return { forward, right, up }
}

const navigation = continuousEdit()
const viewportCamera = createViewportCamera({
  projection(projection) {
    view.mirrored = projection?.mirrored ?? false
    view.near = projection?.near_plane ?? 0.001
    view.far = projection?.far_plane ?? Infinity
  },
  read({ position, forward, world_up, fov }) {
    // A gesture can start before the reflected pose arrives. Keep pending look
    // angles, but take the current position unless the wheel already moved it.
    if (position && !pendingZoom) view.position = [...position]
    if (applyFrame) return
    view.up = world_up ?? [0, 1, 0]
    if (forward) {
      const length = Math.hypot(...forward) || 1
      view.yaw = Math.atan2(forward[0] / length, forward[2] / length)
      view.pitch = Math.asin(Math.max(-1, Math.min(1, forward[1] / length)))
    }
    if (typeof fov === 'number') view.fov = fov
  },
  write(scene, camera) {
    view.up = [0, 1, 0]
    const target = { documentId: scene, kind: 'camera', objectId: camera } as const
    const pose = { position: [...view.position] as Vec3, forward: viewDirection(),
      world_up: [0, 1, 0] as Vec3, fov: view.fov }
    return navigation.run(target, async (lease, collect) => {
      await corona.setCameraPose(scene, camera, pose, lease)
      collect([{ domain: 'scene', action: 'camera.navigate', target, after: pose }])
    })
  },
  created: () => cameraPanel.value?.refresh(),
  failed: reason => {
    if ((reason as { code?: string })?.code === 'CONFLICT') {
      dragMode = null
      pressed.clear()
      cancelScheduledView()
    }
    error.value = describeError(reason)
  },
})

function syncView() {
  if (sceneId.value !== null && !playing.value && !dragMode && !applyFrame) void viewportCamera.select(sceneId.value)
}
function cameraEdited() {
  syncView()
  onSceneEdited()
}
function setGizmoBusy(value: boolean) {
  gizmoBusy.value = value
  if (value) {
    pressed.clear()
    dragMode = null
  }
}
function refreshGizmo() {
  if (!streaming.value || !deleteTarget.value) {
    propertyEpoch.value++
    void refreshActors()
    return
  }
  queueField(deleteTarget.value.guid, 'transform')
  refreshInspector = true
  debouncedSceneChanged.schedule()
}
function applyView() {
  if (!playing.value) void viewportCamera.apply()
}

function scheduleApply() {
  if (applyFrame) return
  applyFrame = requestAnimationFrame(() => {
    applyFrame = 0
    pendingZoom = false
    applyView()
  })
}

function cancelScheduledView() {
  if (applyFrame) cancelAnimationFrame(applyFrame)
  applyFrame = 0
  pendingZoom = false
}

watch(sceneId, scene => {
  cancelScheduledView()
  if (scene === null) void viewportCamera.select(null)
}, { flush: 'sync' })

/** 聚焦：把相机放到选中 actor 前方并看向它（没有选中就回到原点方向）。 */
async function focusSelection() {
  if (sceneId.value === null) return
  // 以相机当前朝向为准，避免内部视角状态和实际位姿不一致导致聚焦时方向跳变。
  const scene = sceneId.value, actor = selectedActor.value
  await viewportCamera.select(scene)
  if (scene !== sceneId.value || actor !== selectedActor.value) return
  let center: Vec3 = [0, 0, 0]
  let radius = 2
  try {
    if (selectedActor.value !== null) {
      const info = await corona.actorInfo(scene, selectedActor.value)
      const position = (info.transform.position ?? [0, 0, 0]) as Vec3
      const scale = (info.transform.scale ?? [1, 1, 1]) as Vec3
      const bounds = info.bounds
      // actor.bounds 是模型空间的 AABB，必须叠加 actor 的平移/旋转/缩放，
      // 否则聚焦会跑到原点（模型放在别处时尤其明显）。
      if (bounds) {
        const { min, max } = bounds
        const half: Vec3 = [
          ((max[0] - min[0]) * Math.abs(scale[0])) / 2,
          ((max[1] - min[1]) * Math.abs(scale[1])) / 2,
          ((max[2] - min[2]) * Math.abs(scale[2])) / 2,
        ]
        center = worldCenter(info.transform, boundsCenter(bounds))
        const extent = Math.hypot(half[0] * 2, half[1] * 2, half[2] * 2)
        if (extent > 1e-4) radius = Math.max(0.5, extent / 2)
        else radius = 1
      } else {
        center = position
        radius = 1
      }
    }
  } catch {
    // 对象刚被删除时退回原点。
  }
  if (scene !== sceneId.value || actor !== selectedActor.value) return
  const direction = viewDirection()
  const distance = Math.max(1, radius * 3)
  // 相机放在 actor 的"来向"一侧并沿用当前视线方向，actor 才会正对镜头。
  view.position = [
    center[0] - direction[0] * distance,
    center[1] - direction[1] * distance,
    center[2] - direction[2] * distance,
  ]
  applyView()
}

function onPointerDown(event: PointerEvent) {
  if (conflict.value || gizmoBusy.value || playing.value || event.button !== 2) return
  // 右键默认会触发菜单，必须拦掉。
  event.preventDefault()
  void viewportCamera.beginNavigation()
  dragMode = 'look'
  lastX = event.clientX
  lastY = event.clientY
  ;(event.target as Element).setPointerCapture?.(event.pointerId)
}

function onPointerMove(event: PointerEvent) {
  if (dragMode === null) return
  const dx = event.clientX - lastX
  const dy = event.clientY - lastY
  lastX = event.clientX
  lastY = event.clientY
  // 镜像投影只翻转屏幕水平方向，俯仰和灵敏度不变。
  view.yaw += horizontalSign.value * dx * 0.01
  view.pitch = Math.max(-1.5, Math.min(1.5, view.pitch - dy * 0.01))
  scheduleApply()
}

function onPointerUp() {
  dragMode = null
}

function onWheel(event: WheelEvent) {
  if (conflict.value || gizmoBusy.value || playing.value) return
  const { forward } = viewBasis()
  const step = (event.deltaY > 0 ? -0.5 : 0.5) * (moveSpeed.value / defaultMoveSpeed)
  pendingZoom = true
  view.position[0] += forward[0] * step
  view.position[1] += forward[1] * step
  view.position[2] += forward[2] * step
  scheduleApply()
}

function isTypingTarget(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null
  return element !== null && /^(INPUT|TEXTAREA|SELECT)$/.test(element.tagName)
}

function onKeyDown(event: KeyboardEvent) {
  if (gizmoBusy.value || playing.value) return
  // 蓝图模式下的按键属于画布，不移动相机。
  if (mode.value !== 'scene') return
  if (event.ctrlKey || event.metaKey || event.altKey) return
  if (isTypingTarget(event.target)) return
  const key = event.key.toLowerCase()
  if (key.length !== 1 || !'wasdqe'.includes(key)) return
  // WASD/QE 默认可能触发页面滚动，拦掉。
  event.preventDefault()
  if ((key === 'a' || key === 'd') && !pressed.has(key) && dragMode === null) {
    void viewportCamera.beginNavigation()
  }
  pressed.add(key)
}

function onKeyUp(event: KeyboardEvent) {
  pressed.delete(event.key.toLowerCase())
}

async function applyHistory(domain: 'scene' | 'documents', redo: boolean, transactionId?: string) {
  menuOpen.value = false
  if (gizmoBusy.value || agentBusy.value || historyBusy.value || savingAll.value || playing.value || playBusy.value || sceneId.value === null || (domain === 'documents' && !projectOpen.value)) return
  if (domain === 'documents' && (blueprintDirty.value || uiDirty.value ||
      blueprintPanel.value?.isSaving() || uiPanel.value?.isSaving())) {
    onStatus({ tone: 'info', text: '请先保存当前蓝图和界面草稿' })
    return
  }
  const journal = recordEdit
  historyBusy.value = true
  const verb = redo ? '重做' : '撤销'
  try {
    if (domain === 'scene') {
      if (!await flushEnvironment() || journal !== recordEdit) return
      if (!await sceneHistory.apply(redo)) {
        onStatus({ tone: 'info', text: '没有可' + verb + '的场景编辑' })
        return
      }
      propertyEpoch.value++
      syncView()
      if (propertyTab.value === 'environment') await environmentPanel.value?.reload()
      if (propertyTab.value === 'camera') await cameraPanel.value?.reload()
      if (journal !== recordEdit) return
      onSceneEdited()
    } else {
      const result = await journal.history(redo, transactionId)
      if (journal !== recordEdit) return
      agentUndo.value = undefined
      if (result.sceneCount) {
        markSceneDirty()
        pendingRefresh.add('scene')
      }
      if (result.files.some(path => path.startsWith('ui/'))) pendingRefresh.add('ui')
      if (result.files.some(path => path.startsWith('blueprints/'))) pendingRefresh.add('blueprint')
    }
    onStatus({ tone: 'success', text: '已' + verb + (domain === 'scene' ? '场景编辑' : '文档事务') })
  } catch (reason) {
    if (journal !== recordEdit) return
    if (transactionId && agentUndo.value?.id === transactionId) agentUndo.value = undefined
    onStatus({ tone: 'error', text: describeError(reason) })
  } finally {
    historyBusy.value = false
    refreshExternal()
  }
}

/** 快捷键走捕获阶段：相机的 WASD 监听不会再看到 Ctrl+S 的 S。 */
function onShortcutKeyDown(event: KeyboardEvent): void {
  if (gizmoBusy.value || agentBusy.value || historyBusy.value || conflict.value) return
  if (event.key === 'F5') {
    if (!started.value) return
    event.preventDefault()
    event.stopPropagation()
    if (event.shiftKey) {
      void stopPlay()
    } else {
      void startPlay()
    }
    return
  }
  if (playing.value) return
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return
  const key = event.key.toLowerCase()
  if (mode.value === 'scene' && !isTypingTarget(event.target) && (key === 'z' || key === 'y')) {
    event.preventDefault()
    event.stopPropagation()
    void applyHistory('scene', key === 'y' || event.shiftKey)
    return
  }
  if (key !== 's') return
  event.preventDefault()
  event.stopPropagation()
  pressed.delete('s')
  void (event.shiftKey ? saveAll() : saveCurrent())
}

/** 每帧根据按住的键移动相机：W/S 前后、A/D 左右、E/Q 上下。 */
function tickMovement(now: number) {
  const dt = lastMoveTime ? Math.min(0.1, (now - lastMoveTime) / 1000) : 0
  lastMoveTime = now
  if (mode.value === 'scene' && pressed.size > 0 && sceneId.value !== null) {
    const { forward, right } = viewBasis()
    let ahead = 0
    let aside = 0
    let lift = 0
    if (pressed.has('w')) ahead += 1
    if (pressed.has('s')) ahead -= 1
    // forward × worldUp 指向负 yaw，左右平移和鼠标转向共用投影方向。
    if (pressed.has('d')) aside -= horizontalSign.value
    if (pressed.has('a')) aside += horizontalSign.value
    if (pressed.has('e')) lift -= 1
    if (pressed.has('q')) lift += 1
    if (ahead !== 0 || aside !== 0 || lift !== 0) {
      const distance = moveSpeed.value * dt
      view.position[0] += (forward[0] * ahead + right[0] * aside) * distance
      view.position[1] += (forward[1] * ahead + right[1] * aside + lift) * distance
      view.position[2] += (forward[2] * ahead + right[2] * aside) * distance
      applyView()
    }
  }
  moveFrame = requestAnimationFrame(tickMovement)
}


async function withErrors(action: () => void | Promise<void>) {
  try {
    error.value = null
    await action()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

let actorRevision = 0
let transformRevision = 0

// The next gesture can start before the debounced scene event arrives.
function acceptTransform(scene: number, id: number, pose: ActorSummary['transform'], guid?: string) {
  if (scene !== sceneId.value) return
  const actor = actors.value.find(row => row.id === id)
  if (!actor || (guid && guid !== actor.guid)) return
  transformRevision++
  actor.transform = pose
  if (guid) propertyPanel.value?.acceptTransform(scene, id, pose)
}

function enterProject(scene: number, isProject = true) {
  started.value = true
  resetCameraRequests()
  projectOpen.value = isProject
  projectEpoch.value += 1
  sceneDirty.value = false
  lastSceneEdit = 0
  void bindScene(scene)
}

/** 顶栏的瞬时状态（保存/关闭）统一落在底栏，内容由 ProjectBar 提供。 */
function onStatus(payload: { tone: 'info' | 'success' | 'error'; text: string }): void {
  if (payload.tone === 'error') reportFault(payload.text)
  statusTone.value = payload.tone
  statusText.value = payload.text
}

function markSceneDirty(): void {
  sceneEditRevision.value += 1
  sceneDirty.value = true
  lastSceneEdit = Date.now()
}

// A panel can be unmounted while its explicit edits are in flight. Keep the
// project's dirty flag independent of which scene or tab is currently visible.
let cameraGeneration = 0
function resetCameraRequests() {
  cameraGeneration++
  pendingCameraEdits.value = 0
  cancelScheduledView()
  void navigation.finish()
  viewportCamera.reset()
}

async function trackCameraEdit(request: Promise<number>) {
  const generation = cameraGeneration
  pendingCameraEdits.value++
  try {
    await request
    if (generation === cameraGeneration) markSceneDirty()
  } catch {
    // The originating panel reports failures. A failed request is not an edit.
  } finally {
    if (generation === cameraGeneration) pendingCameraEdits.value--
  }
}

function onSceneEdited(): void {
  refreshActors()
  markSceneDirty()
}

function onProjectSaved(): void {
  sceneDirty.value = false
  lastSceneEdit = 0
}

async function flushEnvironment(): Promise<boolean> {
  return environmentPanel.value?.flush() ?? true
}

function onProjectClosed(): void {
  resetCameraRequests()
  sceneId.value = null
  selectedActor.value = null
  actors.value = []
  started.value = false
  projectEpoch.value += 1
  setMode('scene')
  blueprintDirty.value = false
  error.value = ''
  projectOpen.value = false
  sceneDirty.value = false
  uiDirty.value = false
  lastSceneEdit = 0
}

async function saveCurrent(): Promise<void> {
  if (playing.value) {
    onStatus({ tone: 'info', text: 'Play 运行中，请先停止' })
    return
  }
  if (mode.value === 'blueprint') {
    const saved = await blueprintPanel.value?.saveNow()
    if (saved) onStatus({ tone: 'success', text: '蓝图已保存' })
    return
  }
  if (mode.value === 'ui') {
    const saved = await uiPanel.value?.saveNow()
    if (saved) onStatus({ tone: 'success', text: '界面已保存' })
    return
  }
  if (!projectOpen.value) {
    onStatus({ tone: 'info', text: '没有打开的工程' })
    return
  }
  await projectBar.value?.save()
}

const savingAll = ref(false)
async function saveAll(): Promise<boolean> {
  if (gizmoBusy.value || agentBusy.value || savingAll.value || historyBusy.value) return false
  const journal = recordEdit
  savingAll.value = true
  try {
    return await saveWorkspace(journal)
  } catch (reason) {
    if (journal === recordEdit) onStatus({ tone: 'error', text: describeError(reason) })
    return false
  } finally {
    savingAll.value = false
  }
}

async function saveWorkspace(journal: typeof recordEdit): Promise<boolean> {
  if (playing.value) {
    onStatus({ tone: 'info', text: 'Play 运行中，请先停止' })
    return false
  }
  const bp = blueprintPanel.value
  const ui = uiPanel.value
  if (projectOpen.value && bp?.isDirty() && ui && uiDirty.value) {
    await commitDocuments([ui.prepareCommit(), bp.prepareCommit()], journal.commit)
    if (journal !== recordEdit) return false
    agentUndo.value = undefined
    await nextTick()
    if (uiDirty.value || bp.isDirty()) throw Error('已提交文档事务，保存期间产生的新修改仍在草稿中')
  } else {
    if (mode.value === 'blueprint' && !await bp?.saveNow()) return false
    if (journal !== recordEdit) return false
    if (projectOpen.value && await ui?.saveNow() === false) return false
  }
  if (journal !== recordEdit) return false
  if (!projectOpen.value) {
    onStatus({ tone: 'info', text: '没有打开的工程' })
    return false
  }
  const saved = await projectBar.value?.save()
  if (journal !== recordEdit) return false
  if (saved) onStatus({ tone: 'success', text: '全部保存完成' })
  return Boolean(saved)
}

function runAutoSave(): void {
  if (gizmoBusy.value || agentBusy.value || playing.value || pendingCameraEdits.value || autoSaveBusy || !projectOpen.value || !sceneDirty.value) return
  if (Date.now() - lastSceneEdit < AUTOSAVE_IDLE_MS) return
  autoSaveBusy = true
  void (async () => {
    try {
      await projectBar.value?.save(true)
    } finally {
      autoSaveBusy = false
    }
  })()
}

async function choosePanel(kind: (typeof PANEL_ITEMS)[number]['kind']) {
  menuOpen.value = false
  if (playing.value) return
  if (mode.value === 'blueprint') {
    if (!await switchMode('scene')) return
  } else setMode('scene')
  if (kind !== 'outliner') propertyTab.value = kind
  await nextTick()
  if (kind === 'outliner') {
    outliner.value?.focus()
    outliner.value?.querySelector('.row--selected')?.scrollIntoView({ block: 'nearest' })
  } else {
    inspector.value?.querySelector<HTMLButtonElement>('.tabs__item.is-active')?.focus()
  }
}

async function bindScene(id: number) {
  sceneId.value = id
  selectedActor.value = null
  propertyTab.value = 'camera'
  actors.value = []
  void viewportCamera.select(id)
  await refreshActors()
}

async function refreshActors() {
  const scene = sceneId.value
  if (scene === null) return
  const revision = ++actorRevision
  const transforms = transformRevision
  await withErrors(async () => {
    const rows = await corona.listActors(scene)
    if (revision !== actorRevision || sceneId.value !== scene) return
    if (transforms !== transformRevision) return refreshActors()
    actors.value = rows
    // Actor 可能在引擎侧被删掉：列表里没有的选中项必须作废，否则后面的写入会打到死 id。
    selectedActor.value = pruneSelection(actors.value, selectedActor.value)
  })
}

const streaming = ref(false)
useActorStatusPolling(sceneId, actors, refreshActors, streaming)

function createActor() {
  if (sceneId.value === null) return
  const scene = sceneId.value
  withErrors(async () => {
    const id = await corona.createActor(
      scene,
      actorDescWithBody({
        name: 'actor',
        transform: { position: [0, 0, 0] },
      }),
    )
    if (sceneId.value !== scene) return
    await refreshActors()
    if (sceneId.value !== scene) return
    selectedActor.value = id
    propertyTab.value = 'actor'
    markSceneDirty()
    const created = actors.value.find(actor => actor.id === id)
    if (created?.guid) {
      try {
        await sceneHistory.trackCreation(scene, id, created.guid)
      } catch (e) {
        onStatus({ tone: 'info', text: '已创建物体，本次创建无法撤销：' + describeError(e) })
      }
    }
  })
}

watch([projectEpoch, sceneId, selectedActor, playing, playBusy], () => {
  confirmActorDelete.value = false
})

async function deleteActor() {
  const scene = sceneId.value
  const actor = deleteTarget.value
  const epoch = projectEpoch.value
  if (!confirmActorDelete.value || scene === null || !actor || deletingActor.value || playing.value || playBusy.value) return
  confirmActorDelete.value = false
  deletingActor.value = true
  try {
    await withErrors(async () => {
      await sceneHistory.remove(scene, actor.id, actor.guid)
      if (projectEpoch.value !== epoch || sceneId.value === null || playing.value) return
      markSceneDirty()
      if (sceneId.value !== scene) return
      if (selectedActor.value === actor.id) selectedActor.value = null
      await refreshActors()
    })
  } finally {
    deletingActor.value = false
  }
}

function selectActor(id: number) {
  selectedActor.value = id
  propertyTab.value = 'actor'
}

/** 双击 actor 标签：选中并把相机放到它前面看向它。 */
function focusActor(id: number) {
  selectedActor.value = id
  propertyTab.value = 'actor'
  withErrors(() => focusSelection())
}

/** 层级栏的导入入口：选一个模型文件，等它就绪后创建 actor 并选中。 */
async function importActorFile(): Promise<void> {
  if (sceneId.value === null || importingActor.value) return
  const scene = sceneId.value
  const epoch = projectEpoch.value
  const chosen = await pickPath('选择模型并创建 Actor', '*.fbx,*.glb,*.gltf,*.obj', false)
  if (!chosen || importingActor.value || scene !== sceneId.value || epoch !== projectEpoch.value) return
  importingActor.value = true
  try {
    error.value = null
    const id = await importActor(scene, chosen)
    if (id === null || sceneId.value !== scene || epoch !== projectEpoch.value) return
    await refreshActors()
    if (sceneId.value !== scene) return
    selectedActor.value = id
    propertyTab.value = 'actor'
    markSceneDirty()
  } catch (reason) {
    error.value = describeError(reason)
  } finally {
    importingActor.value = false
  }
}

function capturePlaySelection(): void {
  actorGuidBeforePlay = selectedActor.value === null
    ? null
    : actors.value.find((actor) => actor.id === selectedActor.value)?.guid ?? null
  propertyTabBeforePlay = propertyTab.value
}

async function restorePlaySelection() {
  if (!started.value || !projectOpen.value) return
  const epoch = projectEpoch.value
  const current = resumeTarget(await project.current())
  if (epoch !== projectEpoch.value || playing.value) return
  if (!current) {
    onProjectClosed()
    return
  }
  await bindScene(current.scene)
  if (epoch !== projectEpoch.value || playing.value || sceneId.value !== current.scene) return
  if (propertyTabBeforePlay === 'environment') propertyTab.value = 'environment'
  if (!actorGuidBeforePlay) return
  const actor = actors.value.find((item) => item.guid === actorGuidBeforePlay)
  if (actor) {
    selectedActor.value = actor.id
    propertyTab.value = propertyTabBeforePlay
  }
}

function applyPlayState(state: PlayState): void {
  if (state.active === playing.value) {
    if (state.active && state.state && state.state !== playPhase.value) {
      playPhase.value = state.state
      if (state.state === 'playing') onStatus({ tone: 'info', text: 'Play 运行中' })
    }
    return
  }
  if (state.active) {
    resetCameraRequests()
    capturePlaySelection()
    if (projectOpen.value) recordEdit({ domain: 'project', action: 'play.start', target: { documentId: sceneId.value ?? 'project' } })
    projectOpenBeforePlay = projectOpen.value
    playing.value = true
    playPhase.value = state.state ?? 'starting'
    pressed.clear()
    dragMode = null
    sceneId.value = null
    selectedActor.value = null
    actors.value = []
    projectOpen.value = false
    sceneDirty.value = false
    lastSceneEdit = 0
    onStatus({ tone: 'info', text: state.state === 'playing' ? 'Play 运行中' : 'Play 启动中…' })
  } else {
    playing.value = false
    playPhase.value = 'idle'
    projectOpen.value = projectOpenBeforePlay
    onStatus(state.error
      ? { tone: 'error', text: `Play 失败：${state.error}` }
      : { tone: 'info', text: 'Play 已停止' })
    void withErrors(async () => {
      await restorePlaySelection()
      if (projectOpen.value) {
        recordEdit({ domain: 'project', action: 'play.stop', target: { documentId: sceneId.value ?? 'project' },
          after: { error: state.error ?? null } })
      }
    })
  }
}

async function startPlay(): Promise<void> {
  if (playBusy.value || playing.value) return
  if (!projectOpen.value) {
    onStatus({ tone: 'info', text: '没有打开的工程' })
    return
  }
  playBusy.value = true
  try {
    if (!(await saveAll())) {
      onStatus({ tone: 'error', text: '保存失败，已取消 Play' })
      return
    }
    playEpoch += 1
    // Play destroys the editing scene before the RPC reply can reach this page.
    pendingPlayStart = { sceneClosed: false }
    const state = await play.start()
    applyPlayState(state)
  } catch (reason) {
    onStatus({ tone: 'error', text: describeError(reason) })
  } finally {
    if (pendingPlayStart?.sceneClosed && !playing.value) onProjectClosed()
    pendingPlayStart = null
    playBusy.value = false
  }
}

async function stopPlay(): Promise<void> {
  if (playBusy.value || !playing.value) return
  playBusy.value = true
  try {
    playEpoch += 1
    onStatus({ tone: 'info', text: '正在停止 Play…' })
    const state = await play.stop()
    applyPlayState(state)
  } catch (reason) {
    onStatus({ tone: 'error', text: describeError(reason) })
  } finally {
    playBusy.value = false
  }
}

async function refreshPlayState(): Promise<void> {
  if ((started.value && !projectOpen.value && !playing.value) || !bridgeAvailable || !rpcReady() || playPollBusy || playBusy.value) return
  playPollBusy = true
  const epoch = playEpoch
  try {
    const state = await play.state()
    if (epoch !== playEpoch) return
    applyPlayState(state)
  } catch {
    // Older hosts have no editor.play_state signal; the editor still works.
  } finally {
    playPollBusy = false
  }
}

const changedActors = new Map<string, Set<string>>()
function queueField(guid: string, field: string) {
  if (!['name', 'visible', 'transform', 'asset_state'].includes(field)) return
  const fields = changedActors.get(guid) ?? new Set<string>()
  fields.add(field)
  changedActors.set(guid, fields)
}
let applyingChanges = false
let reloadList = false
let refreshInspector = false
let deferredScene = 0

async function applyChanges() {
  if (applyingChanges) return
  applyingChanges = true
  try {
    await flushChanges()
  } finally {
    applyingChanges = false
    if (!deferredScene && (changedActors.size || reloadList || refreshInspector)) debouncedSceneChanged.schedule()
  }
}

async function flushChanges() {
  window.clearTimeout(deferredScene)
  deferredScene = 0
  const scene = sceneId.value
  if (scene === null || playing.value) return
  if (gizmoBusy.value || historyBusy.value || conflict.value || propertyPanel.value?.isWriting() ||
      materialPanel.value?.isWriting() || document.activeElement?.matches('input,textarea,select,[contenteditable=true]')) {
    deferredScene = window.setTimeout(applyChanges, 250)
    return
  }
  const fields = new Map(changedActors)
  const targets = actors.value.filter(actor => fields.has(actor.guid))
  const full = reloadList || targets.length !== changedActors.size || targets.length > 8
  changedActors.clear()
  reloadList = false
  if (refreshInspector) propertyEpoch.value++
  refreshInspector = false
  if (full) return refreshActors()
  if (!targets.length) return
  const revision = actorRevision
  const transforms = transformRevision
  try {
    const api = await reflection.bind()
    const patches = await Promise.all(targets.map(async actor => {
      const { guid, asset_state, ...patch } = await api.actor(scene, actor.id)
        .read<Partial<ActorSummary> & { asset_state?: ActorSummary['asset'] }>(
          ['guid', ...fields.get(actor.guid)!])
      if (guid !== actor.guid) throw Error('Actor identity changed')
      return [guid, asset_state === undefined ? patch : { ...patch, asset: asset_state }] as const
    }))
    if (scene !== sceneId.value || revision !== actorRevision) return
    if (transforms !== transformRevision) {
      reloadList = true
      return
    }
    const updates = new Map(patches)
    actors.value = actors.value.map(actor => updates.has(actor.guid) ? { ...actor, ...updates.get(actor.guid) } : actor)
  } catch {
    if (scene === sceneId.value && revision === actorRevision) await refreshActors()
  }
}

const debouncedSceneChanged = createDebouncedRefresh(() => void applyChanges(), 35)
watch([sceneId, projectEpoch, playing], ([scene, , active], _, cleanup) => {
  if (!bridgeAvailable || scene === null || active) return
  const stop = followScene(scene, enabled => { streaming.value = enabled })
  // Coalesce camera bursts independently of actor edits. Keep the last update
  // queued while a local gesture owns the view or a previous read is in flight.
  let cameraTimer = 0
  let cameraReading = false
  function queueCamera(delay = 16) {
    if (cameraTimer) return
    cameraTimer = window.setTimeout(async () => {
      cameraTimer = 0
      if (cameraReading || dragMode || applyFrame || pendingCameraEdits.value || gizmoBusy.value) {
        queueCamera(100)
        return
      }
      cameraReading = true
      try {
        cameraPanel.value?.refresh()
        await viewportCamera.select(scene)
      } finally {
        cameraReading = false
      }
    }, delay)
  }
  const stopSceneEvents = on('scene.changed', change => {
    if (playing.value || sceneId.value === null || change && change.scene !== sceneId.value) return
    if (change?.closed) {
      if (pendingPlayStart) {
        pendingPlayStart.sceneClosed = true
        return
      }
      onProjectClosed()
      onStatus({ tone: 'info', text: '当前场景已在引擎端关闭' })
      return
    }
    if (change?.camera) {
      queueCamera()
      if (!change.reset && !change.fields.length) return
    }
    if (!change || change.reset) reloadList = true
    if (change?.reset && selectedActor.value !== null) refreshInspector = true
    for (const [guid, field, operation] of change?.fields ?? []) {
      queueField(guid, field)
      if (deleteTarget.value?.guid === guid && !isLocalWrite(operation)) refreshInspector = true
    }
    debouncedSceneChanged.schedule()
  })
  cleanup(() => {
    window.clearTimeout(cameraTimer)
    stopSceneEvents()
    stop()
    actorRevision++
    streaming.value = false
    debouncedSceneChanged.cancel()
    window.clearTimeout(deferredScene)
    deferredScene = 0
    changedActors.clear()
    refreshInspector = reloadList = false
  })
}, { immediate: true })

onMounted(() => {
  if (!bridgeAvailable) return
  void refreshPlayState()
  window.setInterval(refreshPlayState, 500)

  // WASD/QE 移动相机；失焦时清空按键，避免"卡住一直走"。
  window.addEventListener('keydown', onShortcutKeyDown, true)
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', () => pressed.clear())
  window.setInterval(runAutoSave, AUTOSAVE_TICK_MS)
  window.addEventListener('beforeunload', (event) => {
    if (!editingDirty.value) return
    event.preventDefault()
    event.returnValue = ''
  })
  // ☰ 面板菜单：点空白处或按 Esc 收起。
  window.addEventListener('click', () => {
    menuOpen.value = false
  })
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') menuOpen.value = false
  })
  moveFrame = requestAnimationFrame(tickMovement)
  // 右键用于轨道旋转，屏蔽浏览器右键菜单。
  window.addEventListener('contextmenu', (event) => event.preventDefault())
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onShortcutKeyDown, true)
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('keyup', onKeyUp)
  void navigation.finish()
  bindJournal(null)
  resetCameraRequests()
  cancelAnimationFrame(moveFrame)
  debouncedSceneChanged.cancel()
})
</script>

<template>
  <StartPage v-if="!started" @opened="enterProject" />

  <div v-else class="app-shell">
    <ConflictDialog v-if="conflict" :conflict="conflict" @choose="chooseConflict" />
    <div v-if="!bridgeAvailable" class="banner banner--top">
      coronaNative 未注入：这需要在 CoronaEngine 宿主里运行（不是普通浏览器）。
    </div>
    <div v-else-if="error" class="banner banner--top">{{ error }}</div>

    <header class="topbar" :inert="historyBusy || agentBusy || gizmoBusy">
      <span class="topbar__brand">C</span>
      <span class="topbar__title">Corona</span>
      <ProjectBar
        ref="projectBar"
        :dirty="editingDirty"
        :pending-edits="pendingCameraEdits > 0"
        :before-save="flushEnvironment"
        :edit-revision="sceneEditRevision"
        :disabled="playing || playBusy"
        :scene="sceneId"
        :is-project="projectOpen"
        @saved="onProjectSaved"
        @closed="onProjectClosed"
        @status="onStatus"
      />
      <button
        class="topbar__saveall"
        :disabled="!projectOpen || playing || savingAll || pendingCameraEdits > 0"
        title="保存工程、蓝图和界面（Ctrl+Shift+S）"
        @click="saveAll"
      >保存全部</button>
      <button
        class="topbar__play"
        data-action="play-start"
        :disabled="!projectOpen || playing || playBusy || deletingActor || pendingCameraEdits > 0"
        title="运行（F5）"
        @click="startPlay"
      >▶ Play</button>
      <button
        class="topbar__stop"
        data-action="play-stop"
        :disabled="!playing || playPhase === 'stopping' || playBusy"
        title="停止（Shift+F5）"
        @click="stopPlay"
      >■ Stop</button>
      <nav class="topbar__modes">
        <button
          :class="{ 'is-active': mode === 'scene' }"
          data-action="mode-scene"
          :disabled="playing"
          @click="switchMode('scene')"
        >场景</button>
        <button
          :class="{ 'is-active': mode === 'blueprint' }"
          data-action="mode-blueprint"
          :disabled="playing"
          @click="switchMode('blueprint')"
        >蓝图</button>
        <button
          :class="{ 'is-active': mode === 'ui' }"
          data-action="mode-ui"
          :disabled="playing || !projectOpen"
          @click="switchMode('ui')"
        >界面</button>
      </nav>
      <button v-if="projectOpen && !playing" class="btn btn--small" data-action="tutorial"
        :aria-pressed="teaching" @click="teaching = !teaching">教学</button>
      <template v-if="projectOpen && !playing">
        <button v-if="mcpState" class="btn btn--small" data-action="mcp"
          :class="{ 'btn--primary': mcpOnline, 'btn--danger': mcpState.error }"
          :aria-pressed="mcpOnline" :aria-busy="mcpChanging"
          :disabled="mcpChanging || mcpState.phase === 'stdio' || !!propertyPanel?.isWriting() || !!materialPanel?.isWriting()"
          :title="mcpState.error || (mcpOnline ? '关闭 MCP ' + mcpState.url : '开启 MCP，允许外部工具访问编辑器')"
          @click="recordEdit.toggleMcp()">{{ mcpState.phase === 'starting' ? '开启中…' : mcpState.phase === 'stopping' ? '关闭中…'
            : mcpState.error ? 'MCP 重试' : mcpOnline ? '关闭 MCP' : '开启 MCP' }}</button>
        <button class="btn btn--small" data-action="assistant" :aria-pressed="drawer === 'chat'"
          @click="drawer === 'chat' ? drawer = null : openAssistant()">助手{{ reminder ? ' •' : '' }}</button>
        <button class="btn btn--small" data-action="package" :aria-pressed="drawer === 'package'"
          @click="drawer = drawer === 'package' ? null : 'package'">打包</button>
      </template>
      <div v-if="!playing" class="topbar__menu-wrap">
        <button class="topbar__menu" title="面板" data-action="panel-menu" :aria-expanded="menuOpen" @click.stop="menuOpen = !menuOpen">☰</button>
        <div v-if="menuOpen" class="topbar__menu-pop" @click.stop>
          <button
            v-for="item in PANEL_ITEMS"
            :key="item.kind"
            class="topbar__menu-item"
            @click="choosePanel(item.kind)"
          >{{ item.label }}</button>
          <template v-if="sceneId !== null">
            <button class="topbar__menu-item" data-action="undo-scene"
              :disabled="!sceneHistory.undoLabel && !environmentPanel?.pending"
              @click="applyHistory('scene', false)">撤销 {{ sceneHistory.undoLabel ?? '场景编辑' }}</button>
            <button class="topbar__menu-item" data-action="redo-scene"
              :disabled="!sceneHistory.redoLabel"
              @click="applyHistory('scene', true)">重做 {{ sceneHistory.redoLabel ?? '场景编辑' }}</button>
          </template>
          <template v-if="projectOpen">
            <button class="topbar__menu-item" @click="applyHistory('documents', false)">撤销文档事务</button>
            <button class="topbar__menu-item" @click="applyHistory('documents', true)">重做文档事务</button>
          </template>
        </div>
      </div>
    </header>

    <div class="main-area" :inert="historyBusy || agentBusy">
    <div v-show="mode === 'scene'" class="workspace">
      <aside :inert="gizmoBusy" ref="outliner" class="dock dock--left" tabindex="-1" aria-label="场景树">
        <div class="dock__head">层级</div>
        <div class="dock__body">
          <section class="dock__group">
            <div class="dock__group-head">
              <span>Actor</span>
              <span class="dock__actions">
                <button
                  class="icon-btn"
                  data-action="new-actor"
                  title="新建空 Actor"
                  :disabled="sceneId === null"
                  @click="createActor"
                >＋</button>
                <button
                  class="icon-btn icon-btn--text"
                  title="导入模型并创建 Actor"
                  :disabled="sceneId === null || importingActor"
                  @click="importActorFile"
                >导入</button>
                <button
                  class="icon-btn icon-btn--text"
                  title="删除选中的 Actor"
                  :disabled="!deleteTarget || playing || playBusy || deletingActor || confirmActorDelete"
                  @click="confirmActorDelete = true"
                >删除</button>
                <button
                  class="icon-btn"
                  title="刷新 Actor 列表"
                  :disabled="sceneId === null"
                  @click="refreshActors"
                >↻</button>
              </span>
            </div>
            <div v-if="confirmActorDelete && deleteTarget" class="dock__delete" @keydown.esc="confirmActorDelete = false">
              <p>删除「{{ deleteTarget.name }}」(#{{ deleteTarget.id }})？</p>
              <p v-if="!sceneHistory.canRestore(deleteTarget.id, deleteTarget.guid)" class="hint">此物体删除后无法撤销。</p>
              <button class="btn" @click="confirmActorDelete = false">取消</button>
              <button class="btn" @click="deleteActor">确认删除</button>
            </div>
            <p v-if="importingActor" class="hint dock__hint" role="status">
              {{ importStatus || '正在刷新…' }}
              <button v-if="canCancelImport" class="btn" @click="cancelImport">取消</button>
            </p>
            <div class="dock__list">
              <div
                v-for="actor in actors"
                :key="actor.id"
                class="row"
                :class="{ 'row--selected': actor.id === selectedActor }"
                @click="selectActor(actor.id)"
                @dblclick="focusActor(actor.id)"
              >
                <span class="row__name">{{ actor.name }}</span>
                <span class="row__meta">{{ assetStateLabel(actor.asset) }}</span>
              </div>
              <p v-if="actors.length === 0" class="empty">场景里还没有 Actor</p>
            </div>
          </section>
        </div>
      </aside>

      <main
        class="viewport"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="onPointerUp"
        @wheel.prevent="onWheel"
        @contextmenu.prevent
      >
        <ViewportGizmo v-if="mode === 'scene' && sceneId !== null && !playing"
          :scene="sceneId" :actor="deleteTarget" :camera="gizmoCamera"
          :disabled="!!conflict || playBusy || savingAll || deletingActor || !!propertyPanel?.isWriting() || !!materialPanel?.isWriting()"
          @busy="setGizmoBusy" @refresh="refreshGizmo"
          @focus="withErrors(() => focusSelection())"
          @transform="acceptTransform"
          @accepted="change => { sceneHistory.remember(change); markSceneDirty() }"
          @error="message => onStatus({ tone: 'error', text: message })" />
        <span v-if="sceneId !== null" class="viewport__chip">场景 · 透视</span>
        <p v-else-if="!playing" class="viewport__hint">正在恢复场景…</p>
      </main>

      <aside :inert="gizmoBusy" ref="inspector" class="dock dock--right">
        <div class="inspector">
          <nav class="tabs">
            <button
              class="tabs__item"
              :class="{ 'is-active': propertyTab === 'camera' }"
              data-action="tab-camera"
              @click="propertyTab = 'camera'"
            >相机</button>
            <button
              class="tabs__item"
              :class="{ 'is-active': propertyTab === 'environment' }"
              data-action="tab-environment"
              @click="propertyTab = 'environment'"
            >环境</button>
            <button
              class="tabs__item"
              :class="{ 'is-active': propertyTab === 'audio' }"
              data-action="tab-audio"
              @click="propertyTab = 'audio'"
            >音频</button>
            <button
              class="tabs__item"
              :class="{ 'is-active': propertyTab === 'assets' }"
              data-action="tab-assets"
              @click="propertyTab = 'assets'"
            >资产</button>
            <button
              class="tabs__item"
              :class="{ 'is-active': propertyTab === 'actor' }"
              data-action="tab-actor"
              @click="propertyTab = 'actor'"
            >Actor</button>
            <button
              class="tabs__item"
              :class="{ 'is-active': propertyTab === 'animation' }"
              data-action="tab-animation"
              @click="propertyTab = 'animation'"
            >动画</button>
          </nav>
          <div class="inspector__body">
            <EnvironmentPanel
              v-if="sceneId !== null"
              v-show="propertyTab === 'environment'"
              ref="environmentPanel"
              :key="`environment-${projectEpoch}-${sceneId}`"
              :scene="sceneId"
              :active="propertyTab === 'environment'"
              @accepted="sceneHistory.rememberPanel"
              @changed="markSceneDirty"
            />
            <CameraPanel
              v-if="propertyTab === 'camera' && sceneId !== null"
              ref="cameraPanel"
              :key="`${projectEpoch}-${sceneId}`"
              :scene="sceneId"
              @accepted="sceneHistory.rememberPanel"
              v-model:move-speed="moveSpeed"
              @creating="trackCameraEdit"
              @changed="cameraEdited"
            />
            <AudioPanel
              v-else-if="propertyTab === 'audio' && sceneId !== null"
              :scene="sceneId"
              :actor="selectedActor"
            />
            <AssetPanel
              v-else-if="propertyTab === 'assets' && sceneId !== null"
              :scene="sceneId"
              @changed="onSceneEdited"
            />
            <template
              v-else-if="propertyTab === 'actor' && sceneId !== null && selectedActor !== null"
            >
              <PropertiesPanel ref="propertyPanel"
                :key="propertyEpoch"
                @transform="acceptTransform"
                @foot-changed="markFootChanged"
                @accepted="change => sceneHistory.remember({ ...change, guid: actors.find(a => a.id === change.actor)?.guid ?? '' })"
                :scene="sceneId"
                :actor="selectedActor"
                @changed="streaming ? markSceneDirty() : onSceneEdited()"
              />
              <MaterialPanel ref="materialPanel"
                :key="`material-${propertyEpoch}`"
                @accepted="sceneHistory.rememberPanel"
                :scene="sceneId"
                :actor="selectedActor"
                @changed="onSceneEdited"
              />
            </template>
            <AnimationPanel :archive="projectOpen"
              v-else-if="propertyTab === 'animation' && sceneId !== null"
              :scene="sceneId"
              :actor="selectedActor"
              @changed="onSceneEdited"
            />
            <p v-if="sceneId === null" class="empty">{{ playing ? 'Play 运行中，停止后可编辑' : '正在恢复场景…' }}</p>
            <p
              v-else-if="propertyTab === 'actor' && selectedActor === null"
              class="empty"
            >在层级里选中一个 Actor</p>
          </div>
        </div>
      </aside>
    </div>

    <BlueprintPanel :key="blueprintEpoch" :initial-document="preferredBlueprint" v-if="mode === 'blueprint'" ref="blueprintPanel" :scene="sceneId" @dirty="blueprintDirty = $event" />
    <UiEditorPanel
      ref="uiPanel"
      v-show="mode === 'ui'"
      :project-open="projectOpen"
      :project-epoch="projectEpoch"
      :active="mode === 'ui' && !playing"
      :disabled="playing"
      @dirty="uiDirty = $event"
    />
    </div>

    <TaskPanel ref="taskPanel" :progress="progress" :key="projectEpoch" :open="teaching && projectOpen && !playing"
      :locate="locateLesson" @ask="openAssistant('下一步怎么做？')" @clear-target="guide.clear" @close="teaching = false" />
    <template v-if="projectOpen && !playing && sceneId !== null">
      <AssistantPanel v-if="drawer === 'chat'" :key="projectEpoch" :scene="sceneId" :initial="question"
        :hint="taskPanel?.snapshot().hint ?? '打开教学面板，选择一项入门任务。'" :fault="lastFault"
        @close="drawer = null" @locate="showLesson" @focus-node="drawer = null; blueprintPanel?.focusNode($event)" />
      <ExportPanel v-if="drawer === 'package'" :key="projectEpoch" :scene="sceneId" :save="saveAll" @close="drawer = null" />
      <aside v-if="!drawer && (blueprintIssue || repetitions >= 2 || lastFault.startsWith('Play 失败')) && reminder !== dismissed"
        class="assistant-hint" role="status">
        <strong>{{ blueprintIssue ? '蓝图检查' : repetitions >= 2 ? '重复错误' : '运行失败' }}</strong>
        <p>{{ reminder.slice(0, 140) }}</p>
        <p v-if="blueprintIssue">{{ diagnosticHint(reminder) }}</p>
        <button v-if="blueprintIssue?.nodeId" class="btn" @click="blueprintPanel?.focusNode(blueprintIssue.nodeId)">定位节点</button>
        <button class="btn" @click="openAssistant('诊断错误')">询问助手</button>
        <button class="btn" @click="dismissed = reminder">忽略</button>
      </aside>
    </template>
    <footer class="statusbar">
      <span>{{ actors.length }} 个 Actor</span>
      <span v-if="selectedActor !== null">Actor #{{ selectedActor }}</span>
      <span
        v-if="statusText"
        class="statusbar__status"
        :class="`statusbar__status--${statusTone}`"
      >{{ statusText }}</span>
      <button v-if="agentUndo" class="btn" data-action="undo-agent" :disabled="historyBusy || playing"
        @click="applyHistory('documents', false, agentUndo.id)">撤销 {{ agentUndo.label }} 的文档事务</button>
      <span class="statusbar__spacer"></span>
      <span class="statusbar__hint">右键转头 · WASD/QE 移动 · 滚轮推拉 · 双击聚焦</span>
      <span>{{ viewModeLabel(mode) }}</span>
    </footer>
  </div>
</template>




<style scoped>
.assistant-hint { position:fixed; bottom:34px; right:16px; z-index:12; max-width:310px; padding:12px;
  border:1px solid var(--c-line-control); border-left:3px solid #dda453; border-radius:6px; background:var(--c-panel);
  color:var(--c-text); box-shadow:0 6px 20px #0005; overflow-wrap:anywhere; font-size:12px; line-height:1.6 }
.assistant-hint p { margin:6px 0 }
</style>
