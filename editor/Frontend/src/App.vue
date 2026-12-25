<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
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
import { bridgeAvailable, corona, importModelAndCreateActor, on, pickPath, play, type ActorSummary, type PlayState, type SceneInfo } from './corona'
import { publishSelection, subscribeSelection, type Selection } from './selection'
import { describeError } from './ui/errors'
import { createDebouncedRefresh } from './ui/invalidation'
import { useActorStatusPolling } from './ui/useActorStatusPolling'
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

function setMode(next: ViewMode) {
  if (mode.value === next) return
  mode.value = next
  pressed.clear()
  dragMode = null
  try {
    sessionStorage.setItem('corona.mode', next)
  } catch {
    // 隐私模式禁用存储时只保留内存状态。
  }
}

const scenes = ref<SceneInfo[]>([])
const actors = ref<ActorSummary[]>([])
const selectedScene = ref<number | null>(null)
const selectedActor = ref<number | null>(null)
const confirmActorDelete = ref(false)
const deletingActor = ref(false)
const deleteTarget = computed(() => actors.value.find(item => item.id === selectedActor.value))
const error = ref<string | null>(null)
const started = ref(false)
const statusText = ref('')
const statusTone = ref<'info' | 'success' | 'error'>('info')
const projectBar = ref<{ save: (quiet?: boolean) => Promise<boolean> } | null>(null)
const blueprintPanel = ref<{ isDirty: () => boolean; saveNow: () => Promise<boolean> } | null>(null)
const uiPanel = ref<{ saveNow: () => Promise<boolean> } | null>(null)
const uiDirty = ref(false)
const projectEpoch = ref(0)
const pendingCameraEdits = ref(0)
const cameraPanel = ref<{ refresh: () => void } | null>(null)
const environmentPanel = ref<InstanceType<typeof EnvironmentPanel> | null>(null)
const projectOpen = ref(false)
const playing = ref(false)
const playBusy = ref(false)
const playPhase = ref('idle')
let projectOpenBeforePlay = false
let playPollBusy = false
let playEpoch = 0
let sceneNameBeforePlay: string | null = null
let actorGuidBeforePlay: string | null = null
let propertyTabBeforePlay: PropertyTab = 'camera'
const sceneDirty = ref(false)
const sceneEditRevision = ref(0)
const blueprintDirty = ref(false)
const editingDirty = computed(() => pendingCameraEdits.value > 0 || environmentPanel.value?.pending ||
  sceneDirty.value || blueprintDirty.value || uiDirty.value)
let lastSceneEdit = 0
let autoSaveBusy = false
const AUTOSAVE_IDLE_MS = 4000
const AUTOSAVE_TICK_MS = 2000
const importingActor = ref(false)
const menuOpen = ref(false)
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
let applyingRemoteSelection = false

const selectedSceneName = computed(() => {
  const scene = scenes.value.find((item) => item.id === selectedScene.value)
  return scene ? scene.name : '未选择场景'
})

// ---- 相机视角 -------------------------------------------------------------
// 相机自身旋转（原地 360° 看四周），不绕场景原点公转。
// 右键拖动 = 转头，中键拖动 = 平移相机，滚轮 = 前后推拉，F = 聚焦选中对象。
type Vec3 = [number, number, number]

const view = {
  position: [2.5, 1.5, -3.5] as Vec3,
  yaw: -0.4636, // atan2(forward.x, forward.z)，与默认朝向 (-0.5, -0.25, 1) 对齐
  pitch: -0.22,
  fov: 60,
}
type DragMode = 'look' | null
let dragMode: DragMode = null
let lastX = 0
let lastY = 0
let applyFrame = 0

// WASD 前后左右、QE 上下（按键状态由 rAF 循环消费）。
const pressed = new Set<string>()
const MOVE_SPEED = 3.5 // 单位/秒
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

const viewportCamera = createViewportCamera({
  read({ position, forward, fov }) {
    if (position) view.position = [...position]
    if (forward) {
      const length = Math.hypot(...forward) || 1
      view.yaw = Math.atan2(forward[0] / length, forward[2] / length)
      view.pitch = Math.asin(Math.max(-1, Math.min(1, forward[1] / length)))
    }
    if (typeof fov === 'number') view.fov = fov
  },
  write(scene, camera) {
    return corona.setCameraPose(scene, camera, {
      position: [...view.position],
      forward: viewDirection(),
      world_up: [0, 1, 0],
      fov: view.fov,
    })
  },
  created: () => cameraPanel.value?.refresh(),
  failed: reason => { error.value = describeError(reason) },
})

function applyView() {
  if (!playing.value) void viewportCamera.apply()
}

function scheduleApply() {
  if (applyFrame) return
  applyFrame = requestAnimationFrame(() => {
    applyFrame = 0
    applyView()
  })
}

function cancelScheduledView() {
  if (applyFrame) cancelAnimationFrame(applyFrame)
  applyFrame = 0
}

watch(selectedScene, scene => {
  cancelScheduledView()
  if (scene === null) void viewportCamera.select(null)
}, { flush: 'sync' })

/** 聚焦：把相机放到选中 actor 前方并看向它（没有选中就回到原点方向）。 */
/** 按 pitch/yaw/roll（弧度，Rz·Ry·Rx）旋转一个向量。 */
function rotateVec(value: Vec3, rotation: { pitch?: number; yaw?: number; roll?: number }): Vec3 {
  const pitch = rotation.pitch ?? 0
  const yaw = rotation.yaw ?? 0
  const roll = rotation.roll ?? 0
  const cx = Math.cos(pitch)
  const sx = Math.sin(pitch)
  const cy = Math.cos(yaw)
  const sy = Math.sin(yaw)
  const cz = Math.cos(roll)
  const sz = Math.sin(roll)
  // 先绕 X（pitch），再绕 Y（yaw），最后绕 Z（roll）。
  const y1 = value[1] * cx - value[2] * sx
  const z1 = value[1] * sx + value[2] * cx
  const x2 = value[0] * cy + z1 * sy
  const z2 = -value[0] * sy + z1 * cy
  return [x2 * cz - y1 * sz, x2 * sz + y1 * cz, z2]
}

async function focusSelection() {
  if (selectedScene.value === null) return
  // 以相机当前朝向为准，避免内部视角状态和实际位姿不一致导致聚焦时方向跳变。
  const scene = selectedScene.value, actor = selectedActor.value
  await viewportCamera.select(scene)
  if (scene !== selectedScene.value || actor !== selectedActor.value) return
  let center: Vec3 = [0, 0, 0]
  let radius = 2
  try {
    if (selectedActor.value !== null) {
      const info = await corona.actorInfo(scene, selectedActor.value)
      const position = (info.transform.position ?? [0, 0, 0]) as Vec3
      const scale = (info.transform.scale ?? [1, 1, 1]) as Vec3
      const rotation = info.transform.rotation ?? {}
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
        const localCenter: Vec3 = [
          ((min[0] + max[0]) / 2) * scale[0],
          ((min[1] + max[1]) / 2) * scale[1],
          ((min[2] + max[2]) / 2) * scale[2],
        ]
        const rotated = rotateVec(localCenter, rotation)
        center = [position[0] + rotated[0], position[1] + rotated[1], position[2] + rotated[2]]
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
  if (scene !== selectedScene.value || actor !== selectedActor.value) return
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
  if (playing.value || event.button !== 2) return
  // 右键默认会触发菜单，必须拦掉。
  event.preventDefault()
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
  // 原地转头：yaw 不限制（可 360°），pitch 限制在接近 ±90°，上下方向与上一版相反。
  view.yaw += dx * 0.01
  view.pitch = Math.max(-1.5, Math.min(1.5, view.pitch - dy * 0.01))
  scheduleApply()
}

function onPointerUp() {
  dragMode = null
}

function onWheel(event: WheelEvent) {
  if (playing.value) return
  const { forward } = viewBasis()
  const step = event.deltaY > 0 ? -0.5 : 0.5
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
  if (playing.value) return
  // 蓝图模式下的按键属于画布，不移动相机。
  if (mode.value !== 'scene') return
  if (event.ctrlKey || event.metaKey || event.altKey) return
  if (isTypingTarget(event.target)) return
  const key = event.key.toLowerCase()
  if (key.length !== 1 || !'wasdqe'.includes(key)) return
  // WASD/QE 默认可能触发页面滚动，拦掉。
  event.preventDefault()
  pressed.add(key)
}

function onKeyUp(event: KeyboardEvent) {
  pressed.delete(event.key.toLowerCase())
}

/** 快捷键走捕获阶段：相机的 WASD 监听不会再看到 Ctrl+S 的 S。 */
function onShortcutKeyDown(event: KeyboardEvent): void {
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
  if (event.key.toLowerCase() !== 's') return
  event.preventDefault()
  event.stopPropagation()
  pressed.delete('s')
  void (event.shiftKey ? saveAll() : saveCurrent())
}

/** 每帧根据按住的键移动相机：W/S 前后、A/D 左右、E/Q 上下。 */
function tickMovement(now: number) {
  const dt = lastMoveTime ? Math.min(0.1, (now - lastMoveTime) / 1000) : 0
  lastMoveTime = now
  if (mode.value === 'scene' && pressed.size > 0 && selectedScene.value !== null) {
    const { forward, right } = viewBasis()
    let ahead = 0
    let aside = 0
    let lift = 0
    if (pressed.has('w')) ahead += 1
    if (pressed.has('s')) ahead -= 1
    // 屏幕方向与引擎 right/world-up 的符号相反：D 向右、A 向左，E 向上、Q 向下。
    if (pressed.has('d')) aside -= 1
    if (pressed.has('a')) aside += 1
    if (pressed.has('e')) lift -= 1
    if (pressed.has('q')) lift += 1
    if (ahead !== 0 || aside !== 0 || lift !== 0) {
      const distance = MOVE_SPEED * dt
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

let sceneRevision = 0
let actorRevision = 0

async function refreshScenes() {
  if (!started.value) return
  const revision = ++sceneRevision
  let rows: SceneInfo[]
  try {
    rows = await corona.listScenes()
  } catch (reason) {
    if (revision === sceneRevision) error.value = describeError(reason)
    return
  }
  if (revision !== sceneRevision) return
  scenes.value = rows
  // A scene created or destroyed outside the UI (for example through MCP) may not be the one the
  // panel still points at; drop a dead selection instead of keeping stale actor ids.
  if (selectedScene.value !== null && !scenes.value.some((scene) => scene.id === selectedScene.value)) {
    selectedScene.value = null
    selectedActor.value = null
    actors.value = []
  }
  if (selectedScene.value === null && scenes.value.length > 0) {
    selectScene(scenes.value[0].id)
  }
}

// 项目栏通过 embedded_python 建好场景，页面只拿到场景 id：刷新列表再选中它。
// `isProject` 为 false 表示这是外部场景导入：场景能编辑，但没有项目可写盘，不能开自动保存。
function onProjectOpened(scene: number, isProject = true) {
  resetCameraRequests()
  projectOpen.value = isProject
  projectEpoch.value += 1
  sceneDirty.value = false
  lastSceneEdit = 0
  refreshScenes()
  selectScene(scene)
  publishSelection({ scene, actor: null })
}

/** 顶栏的瞬时状态（打开/导入/保存/关闭）统一落在底栏，内容由 ProjectBar 提供。 */
function onStatus(payload: { tone: 'info' | 'success' | 'error'; text: string }): void {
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
  selectedScene.value = null
  selectedActor.value = null
  actors.value = []
  refreshScenes()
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

async function saveAll(): Promise<boolean> {
  if (playing.value) {
    onStatus({ tone: 'info', text: 'Play 运行中，请先停止' })
    return false
  }
  if (mode.value === 'blueprint') {
    const saved = await blueprintPanel.value?.saveNow()
    if (!saved) return false
  }
  if (projectOpen.value) {
    const uiSaved = await uiPanel.value?.saveNow()
    if (uiSaved === false) return false
  }
  if (!projectOpen.value) {
    onStatus({ tone: 'info', text: '没有打开的工程' })
    return false
  }
  const saved = await projectBar.value?.save()
  if (saved) onStatus({ tone: 'success', text: '全部保存完成' })
  return Boolean(saved)
}

function runAutoSave(): void {
  if (playing.value || pendingCameraEdits.value || autoSaveBusy || !projectOpen.value || !sceneDirty.value) return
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
  setMode('scene')
  if (kind !== 'outliner') propertyTab.value = kind
  await nextTick()
  if (kind === 'outliner') {
    outliner.value?.focus()
    outliner.value?.querySelector('.row--selected')?.scrollIntoView({ block: 'nearest' })
  } else {
    inspector.value?.querySelector<HTMLButtonElement>('.tabs__item.is-active')?.focus()
  }
}

function applyRemoteSelection(selection: Selection): void {
  if (selection.scene === selectedScene.value && selection.actor === selectedActor.value) return
  applyingRemoteSelection = true
  if (selection.scene !== selectedScene.value) {
    if (selection.scene === null) {
      selectedScene.value = null
      selectedActor.value = null
      actors.value = []
    } else {
      selectScene(selection.scene)
      selectedActor.value = selection.actor
    }
  } else {
    selectedActor.value = selection.actor
  }
  applyingRemoteSelection = false
}

watch([selectedScene, selectedActor], ([scene, actor]) => {
  if (!applyingRemoteSelection) publishSelection({ scene, actor })
})

/** 开始页创建/打开项目后进入编辑器；选择场景时异步补齐默认相机。 */
function enterProject(scene: number, isProject = true) {
  started.value = true
  onProjectOpened(scene, isProject)
}

function selectScene(id: number) {
  if (playing.value) return
  withErrors(() => {
    selectedScene.value = id
    selectedActor.value = null
    propertyTab.value = 'camera'
    actors.value = []
    void refreshActors()
    void viewportCamera.select(id)
  })
}

async function refreshActors() {
  const scene = selectedScene.value
  if (scene === null) return
  const revision = ++actorRevision
  await withErrors(async () => {
    const rows = await corona.listActors(scene)
    if (revision !== actorRevision || selectedScene.value !== scene) return
    actors.value = rows
    // Actor 可能在引擎侧被删掉：列表里没有的选中项必须作废，否则后面的写入会打到死 id。
    selectedActor.value = pruneSelection(actors.value, selectedActor.value)
  })
}

// scene.changed 的批量失效只覆盖“actor 已创建”，几何资源就绪发生在之后；
// 列表里还有 queued/loading 时定时重拉，全部进入 ready/failed 后自动停止。
useActorStatusPolling(selectedScene, actors, refreshActors)

function createScene() {
  withErrors(async () => {
    const id = await corona.createScene('scene')
    refreshScenes()
    selectScene(id)
    markSceneDirty()
  })
}

function createActor() {
  if (selectedScene.value === null) return
  const scene = selectedScene.value
  withErrors(async () => {
    const id = await corona.createActor(
      scene,
      actorDescWithBody({
        name: 'actor',
        transform: { position: [0, 0, 0] },
      }),
    )
    if (selectedScene.value !== scene) return
    await refreshActors()
    if (selectedScene.value !== scene) return
    selectedActor.value = id
    propertyTab.value = 'actor'
    markSceneDirty()
  })
}

watch([projectEpoch, selectedScene, selectedActor, playing, playBusy], () => {
  confirmActorDelete.value = false
})

async function deleteActor() {
  const scene = selectedScene.value
  const actor = deleteTarget.value
  const epoch = projectEpoch.value
  if (!confirmActorDelete.value || scene === null || !actor || deletingActor.value || playing.value || playBusy.value) return
  confirmActorDelete.value = false
  deletingActor.value = true
  try {
    await withErrors(async () => {
      await corona.destroyActor(scene, actor.id)
      if (projectEpoch.value !== epoch || selectedScene.value === null || playing.value) return
      markSceneDirty()
      if (selectedScene.value !== scene) return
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
  if (selectedScene.value === null || importingActor.value) return
  const chosen = await pickPath('选择模型并创建 Actor', '*.fbx,*.glb,*.gltf,*.obj', false)
  if (!chosen) return
  importingActor.value = true
  try {
    error.value = null
    const scene = selectedScene.value
    if (scene === null) return
    const id = await importModelAndCreateActor(scene, chosen)
    if (selectedScene.value !== scene) return
    await refreshActors()
    if (selectedScene.value !== scene) return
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
  sceneNameBeforePlay = selectedScene.value === null
    ? null
    : scenes.value.find((scene) => scene.id === selectedScene.value)?.name ?? null
  actorGuidBeforePlay = selectedActor.value === null
    ? null
    : actors.value.find((actor) => actor.id === selectedActor.value)?.guid ?? null
  propertyTabBeforePlay = propertyTab.value
}

async function restorePlaySelection() {
  await refreshScenes()
  if (sceneNameBeforePlay) {
    const scene = scenes.value.find((item) => item.name === sceneNameBeforePlay)
    if (scene) selectScene(scene.id)
  }
  if (selectedScene.value === null) return
  await refreshActors()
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
    projectOpenBeforePlay = projectOpen.value
    playing.value = true
    playPhase.value = state.state ?? 'starting'
    pressed.clear()
    dragMode = null
    selectedScene.value = null
    selectedActor.value = null
    scenes.value = []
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
    restorePlaySelection()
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
    const state = await play.start()
    applyPlayState(state)
  } catch (reason) {
    onStatus({ tone: 'error', text: describeError(reason) })
  } finally {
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
  if (!bridgeAvailable || playPollBusy || playBusy.value) return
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

const debouncedSceneChanged = createDebouncedRefresh(() => {
  if (playing.value) return
  withErrors(() => {
    refreshScenes()
    refreshActors()
  })
})

let stopSceneEvents: (() => void) | undefined
onMounted(() => {
  if (!bridgeAvailable) return
  withErrors(refreshScenes)
  subscribeSelection(applyRemoteSelection)
  void refreshPlayState()
  window.setInterval(refreshPlayState, 500)
  // 连续多帧的场景变更只刷新一次列表。
  stopSceneEvents = on('scene.changed', () => debouncedSceneChanged.schedule())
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
  stopSceneEvents?.()
  resetCameraRequests()
  cancelAnimationFrame(moveFrame)
  debouncedSceneChanged.cancel()
})
</script>

<template>
  <StartPage v-if="!started" @opened="enterProject" />

  <div v-else class="app-shell">
    <div v-if="!bridgeAvailable" class="banner banner--top">
      coronaNative 未注入：这需要在 CoronaEngine 宿主里运行（不是普通浏览器）。
    </div>
    <div v-else-if="error" class="banner banner--top">{{ error }}</div>

    <header class="topbar">
      <span class="topbar__brand">C</span>
      <span class="topbar__title">Corona</span>
      <ProjectBar
        ref="projectBar"
        :dirty="editingDirty"
        :pending-edits="pendingCameraEdits > 0"
        :before-save="flushEnvironment"
        :edit-revision="sceneEditRevision"
        :disabled="playing"
        @opened="onProjectOpened"
        @saved="onProjectSaved"
        @closed="onProjectClosed"
        @status="onStatus"
      />
      <button
        class="topbar__saveall"
        :disabled="!projectOpen || playing || pendingCameraEdits > 0"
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
          @click="setMode('scene')"
        >场景</button>
        <button
          :class="{ 'is-active': mode === 'blueprint' }"
          data-action="mode-blueprint"
          :disabled="playing"
          @click="setMode('blueprint')"
        >蓝图</button>
        <button
          :class="{ 'is-active': mode === 'ui' }"
          data-action="mode-ui"
          :disabled="playing || !projectOpen"
          @click="setMode('ui')"
        >界面</button>
      </nav>
      <span class="topbar__scene">{{ selectedSceneName }}</span>
      <div v-if="!playing" class="topbar__menu-wrap">
        <button class="topbar__menu" title="面板" data-action="panel-menu" :aria-expanded="menuOpen" @click.stop="menuOpen = !menuOpen">☰</button>
        <div v-if="menuOpen" class="topbar__menu-pop" @click.stop>
          <button
            v-for="item in PANEL_ITEMS"
            :key="item.kind"
            class="topbar__menu-item"
            @click="choosePanel(item.kind)"
          >{{ item.label }}</button>
        </div>
      </div>
    </header>

    <div class="main-area">
    <div v-show="mode === 'scene'" class="workspace">
      <aside ref="outliner" class="dock dock--left" tabindex="-1" aria-label="场景树">
        <div class="dock__head">层级</div>
        <div class="dock__body">
          <section class="dock__group">
            <div class="dock__group-head">
              <span>场景</span>
              <span class="dock__actions">
                <button class="icon-btn" title="新建场景" @click="createScene">＋</button>
                <button class="icon-btn" title="刷新场景列表" @click="refreshScenes">↻</button>
              </span>
            </div>
            <div class="dock__list">
              <div
                v-for="scene in scenes"
                :key="scene.id"
                class="row"
                :class="{ 'row--selected': scene.id === selectedScene }"
                @click="selectScene(scene.id)"
              >
                <span class="row__name">{{ scene.name }}</span>
                <span class="row__meta">#{{ scene.id }}</span>
              </div>
              <p v-if="scenes.length === 0" class="empty">还没有场景</p>
            </div>
          </section>

          <section class="dock__group">
            <div class="dock__group-head">
              <span>Actor</span>
              <span class="dock__actions">
                <button
                  class="icon-btn"
                  title="新建空 Actor"
                  :disabled="selectedScene === null"
                  @click="createActor"
                >＋</button>
                <button
                  class="icon-btn icon-btn--text"
                  title="导入模型并创建 Actor"
                  :disabled="selectedScene === null || importingActor"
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
                  :disabled="selectedScene === null"
                  @click="refreshActors"
                >↻</button>
              </span>
            </div>
            <div v-if="confirmActorDelete && deleteTarget" class="dock__delete" @keydown.esc="confirmActorDelete = false">
              <p>删除「{{ deleteTarget.name }}」(#{{ deleteTarget.id }})？</p>
              <button class="btn" @click="confirmActorDelete = false">取消</button>
              <button class="btn" @click="deleteActor">确认删除</button>
            </div>
            <p v-if="importingActor" class="hint dock__hint">导入中…</p>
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
        <span v-if="selectedScene !== null" class="viewport__chip">场景 · 透视</span>
        <p v-else class="viewport__hint">新建或选择一个场景</p>
      </main>

      <aside ref="inspector" class="dock dock--right">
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
              v-if="selectedScene !== null"
              v-show="propertyTab === 'environment'"
              ref="environmentPanel"
              :key="`environment-${projectEpoch}-${selectedScene}`"
              :scene="selectedScene"
              :active="propertyTab === 'environment'"
              @changed="markSceneDirty"
            />
            <CameraPanel
              v-if="propertyTab === 'camera' && selectedScene !== null"
              ref="cameraPanel"
              :key="`${projectEpoch}-${selectedScene}`"
              :scene="selectedScene"
              @creating="trackCameraEdit"
              @changed="onSceneEdited"
            />
            <AudioPanel
              v-else-if="propertyTab === 'audio' && selectedScene !== null"
              :scene="selectedScene"
              :actor="selectedActor"
            />
            <AssetPanel
              v-else-if="propertyTab === 'assets' && selectedScene !== null"
              :scene="selectedScene"
              @changed="onSceneEdited"
            />
            <template
              v-else-if="propertyTab === 'actor' && selectedScene !== null && selectedActor !== null"
            >
              <PropertiesPanel
                :scene="selectedScene"
                :actor="selectedActor"
                @changed="onSceneEdited"
              />
              <MaterialPanel
                :scene="selectedScene"
                :actor="selectedActor"
                @changed="onSceneEdited"
              />
            </template>
            <AnimationPanel
              v-else-if="propertyTab === 'animation' && selectedScene !== null"
              :scene="selectedScene"
              :actor="selectedActor"
              @changed="onSceneEdited"
            />
            <p v-if="selectedScene === null" class="empty">新建或选择一个场景</p>
            <p
              v-else-if="propertyTab === 'actor' && selectedActor === null"
              class="empty"
            >在层级里选中一个 Actor</p>
          </div>
        </div>
      </aside>
    </div>

    <BlueprintPanel v-if="mode === 'blueprint'" ref="blueprintPanel" :scene="selectedScene" @dirty="blueprintDirty = $event" />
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

    <footer class="statusbar">
      <span>{{ selectedSceneName }}</span>
      <span>{{ actors.length }} 个 Actor</span>
      <span v-if="selectedActor !== null">Actor #{{ selectedActor }}</span>
      <span
        v-if="statusText"
        class="statusbar__status"
        :class="`statusbar__status--${statusTone}`"
      >{{ statusText }}</span>
      <span class="statusbar__spacer"></span>
      <span class="statusbar__hint">右键转头 · WASD/QE 移动 · 滚轮推拉 · 双击聚焦</span>
      <span>{{ viewModeLabel(mode) }}</span>
    </footer>
  </div>
</template>



