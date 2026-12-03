<script setup lang="ts">
import { onMounted, ref } from 'vue'
import AssetPanel from './components/AssetPanel.vue'
import CameraPanel from './components/CameraPanel.vue'
import MaterialPanel from './components/MaterialPanel.vue'
import PropertiesPanel from './components/PropertiesPanel.vue'
import { bridgeAvailable, corona, on, type ActorSummary, type SceneInfo } from './corona'

const scenes = ref<SceneInfo[]>([])
const actors = ref<ActorSummary[]>([])
const selectedScene = ref<number | null>(null)
const selectedActor = ref<number | null>(null)
const error = ref<string | null>(null)

// ---- 轨道相机 -------------------------------------------------------------
// 视口透明：右键拖动 = 轨道旋转，中键拖动 = 平移，滚轮 = 缩放，F = 聚焦选中对象。
const orbit = {
  target: [0, 0, 0] as [number, number, number],
  distance: 5,
  yaw: 0.6,
  pitch: 0.25,
  fov: 60,
}
type DragMode = 'orbit' | 'pan' | null
let dragMode: DragMode = null
let lastX = 0
let lastY = 0
let orbitPending = false

function orbitCameraId(scene: number): number | null {
  const cameras = corona.listCameras(scene)
  const active = cameras.find((camera) => camera.active) ?? cameras[0]
  return active ? active.id : null
}

type Vec3 = [number, number, number]

function orbitBasis(): { position: Vec3; forward: Vec3; right: Vec3; up: Vec3 } {
  const { target, distance, yaw, pitch } = orbit
  const cp = Math.cos(pitch)
  const position: Vec3 = [
    target[0] + distance * cp * Math.sin(yaw),
    target[1] + distance * Math.sin(pitch),
    target[2] + distance * cp * Math.cos(yaw),
  ]
  const forward: Vec3 = [
    (target[0] - position[0]) / distance,
    (target[1] - position[1]) / distance,
    (target[2] - position[2]) / distance,
  ]
  // right = forward × worldUp；up = right × forward
  const right: Vec3 = [
    forward[1] * 0 - forward[2] * 1,
    forward[2] * 0 - forward[0] * 0,
    forward[0] * 1 - forward[1] * 0,
  ]
  const rightLength = Math.hypot(right[0], right[1], right[2]) || 1
  right[0] /= rightLength
  right[1] /= rightLength
  right[2] /= rightLength
  const up: Vec3 = [
    right[1] * forward[2] - right[2] * forward[1],
    right[2] * forward[0] - right[0] * forward[2],
    right[0] * forward[1] - right[1] * forward[0],
  ]
  return { position, forward, right, up }
}

function applyOrbit() {
  if (selectedScene.value === null) return
  try {
    const scene = selectedScene.value
    let camera = orbitCameraId(scene)
    if (camera === null) {
      camera = corona.createCamera(scene, { view: { open: true, width: 1280, height: 720 } })
      corona.setActiveCamera(scene, camera)
    }
    const { position, forward } = orbitBasis()
    corona.setCameraPose(scene, camera, {
      position,
      forward,
      world_up: [0, 1, 0],
      fov: orbit.fov,
    })
  } catch {
    // 交互期间的瞬时错误（例如相机刚被删除）直接忽略。
  }
}

function scheduleOrbit() {
  if (orbitPending) return
  orbitPending = true
  requestAnimationFrame(() => {
    orbitPending = false
    applyOrbit()
  })
}

/** 聚焦：把轨道中心对到选中 actor（没有选中就回到原点）。 */
function focusSelection() {
  if (selectedScene.value === null) return
  let center: Vec3 = [0, 0, 0]
  let radius = 2
  try {
    if (selectedActor.value !== null) {
      const info = corona.actorInfo(selectedScene.value, selectedActor.value)
      if (info.bounds) {
        const { min, max } = info.bounds
        center = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2]
        radius = Math.max(0.5, Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2)
      }
    }
  } catch {
    // 对象刚被删除时退回原点。
  }
  orbit.target = center
  orbit.distance = Math.max(1, radius * 3)
  applyOrbit()
}

function onPointerDown(event: PointerEvent) {
  if (event.button !== 1 && event.button !== 2) return
  // 右键/中键默认会触发菜单或自动滚动，必须拦掉。
  event.preventDefault()
  dragMode = event.button === 2 ? 'orbit' : 'pan'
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
  if (dragMode === 'orbit') {
    // 方向与上一版相反：向右拖看到的是物体向右转，向下拖视角向下。
    orbit.yaw += dx * 0.01
    orbit.pitch = Math.max(-1.4, Math.min(1.4, orbit.pitch + dy * 0.01))
  } else {
    const { right, up } = orbitBasis()
    const scale = orbit.distance * 0.0015
    // 拖右 -> 场景跟手，轨道中心向左移；拖下 -> 中心向上移。
    orbit.target[0] += (-right[0] * dx + up[0] * dy) * scale
    orbit.target[1] += (-right[1] * dx + up[1] * dy) * scale
    orbit.target[2] += (-right[2] * dx + up[2] * dy) * scale
  }
  scheduleOrbit()
}

function onPointerUp() {
  dragMode = null
}

function onWheel(event: WheelEvent) {
  orbit.distance = Math.max(0.5, Math.min(50, orbit.distance * (event.deltaY > 0 ? 1.1 : 0.9)))
  scheduleOrbit()
}


function withErrors(action: () => void) {
  try {
    error.value = null
    action()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

function refreshScenes() {
  scenes.value = corona.listScenes()
  if (selectedScene.value === null && scenes.value.length > 0) {
    selectScene(scenes.value[0].id)
  }
}

function ensureCamera(scene: number) {
  if (corona.listCameras(scene).length > 0) return
  // 空场景的默认环境太暗（天空/太阳接近 0），先给一套能看见地板和天空的默认值。
  corona.setEnvironment(scene, {
    sun_direction: [0, 1, 0],
    sun_intensity: 200,
    sky_intensity: 300,
    gravity: [0, -9.8, 0],
    floor_y: 0,
    floor_restitution: 0.6,
  })
  // 新建场景没有相机：给一个能看见原点的默认视角，否则引擎不渲染任何画面。
  const id = corona.createCamera(scene, {
    pose: { position: [2.5, 1.5, -3.5], forward: [-0.5, -0.25, 1], world_up: [0, 1, 0], fov: 60 },
    view: { open: true, width: 1280, height: 720 },
  })
  corona.setActiveCamera(scene, id)
}

function selectScene(id: number) {
  withErrors(() => {
    selectedScene.value = id
    selectedActor.value = null
    ensureCamera(id)
    actors.value = corona.listActors(id)
  })
}

function refreshActors() {
  if (selectedScene.value === null) return
  withErrors(() => {
    actors.value = corona.listActors(selectedScene.value as number)
  })
}

function createScene() {
  withErrors(() => {
    const id = corona.createScene('scene')
    refreshScenes()
    selectScene(id)
  })
}

function createActor() {
  if (selectedScene.value === null) return
  withErrors(() => {
    const id = corona.createActor(selectedScene.value as number, {
      name: 'actor',
      transform: { position: [0, 0, 0] },
    })
    refreshActors()
    selectedActor.value = id
  })
}

function selectActor(id: number) {
  selectedActor.value = id
}

onMounted(() => {
  if (!bridgeAvailable) return
  withErrors(refreshScenes)
  // 引擎推送的场景变更事件：actor 增删改后自动刷新列表。
  on('scene.changed', () => withErrors(refreshActors))
  // F 聚焦选中对象；输入框里不拦截。
  window.addEventListener('keydown', (event) => {
    const target = event.target as HTMLElement | null
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return
    if (event.key === 'f' || event.key === 'F') {
      event.preventDefault()
      focusSelection()
    }
  })
  // 右键用于轨道旋转，屏蔽浏览器右键菜单。
  window.addEventListener('contextmenu', (event) => event.preventDefault())
})
</script>

<template>
  <div v-if="!bridgeAvailable" class="banner">
    coronaNative 未注入：这需要在 CoronaEngine 宿主里运行（不是普通浏览器）。
  </div>
  <div v-else-if="error" class="banner">{{ error }}</div>

  <!-- 透明交互层：面板之外的地方拖动 = 轨道旋转，滚轮 = 缩放。 -->
  <div
    class="viewport"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
    @wheel.prevent="onWheel"
    @contextmenu.prevent
  ></div>

  <div class="layout">
    <section class="panel">
      <h2>Scenes</h2>
      <div class="toolbar">
        <button class="primary" @click="createScene">新建场景</button>
        <button @click="refreshScenes">刷新</button>
      </div>
      <div class="list">
        <div
          v-for="scene in scenes"
          :key="scene.id"
          class="row"
          :class="{ selected: scene.id === selectedScene }"
          @click="selectScene(scene.id)"
        >
          <span>{{ scene.name }}</span>
          <span class="tag">#{{ scene.id }}</span>
        </div>
        <p v-if="scenes.length === 0" class="muted">还没有场景</p>
      </div>
    </section>

    <section class="panel">
      <h2>Actors</h2>
      <div class="toolbar">
        <button :disabled="selectedScene === null" @click="createActor">新建 Actor</button>
        <button :disabled="selectedScene === null" @click="refreshActors">刷新</button>
      </div>
      <div class="list">
        <div
          v-for="actor in actors"
          :key="actor.id"
          class="row"
          :class="{ selected: actor.id === selectedActor }"
          @click="selectActor(actor.id)"
        >
          <span>{{ actor.name }}</span>
          <span class="tag">{{ actor.asset }}</span>
        </div>
        <p v-if="actors.length === 0" class="muted">场景里还没有 actor</p>
      </div>
    </section>

    <section class="workspace">
      <CameraPanel v-if="selectedScene !== null" :scene="selectedScene" @changed="refreshActors" />
      <MaterialPanel
        v-if="selectedScene !== null && selectedActor !== null"
        :scene="selectedScene"
        :actor="selectedActor"
        @changed="refreshActors"
      />
      <AssetPanel v-if="selectedScene !== null" :scene="selectedScene" @changed="refreshActors" />
      <PropertiesPanel
        v-if="selectedScene !== null && selectedActor !== null"
        :scene="selectedScene"
        :actor="selectedActor"
        @changed="refreshActors"
      />
      <p v-else class="muted">选中一个 actor 查看属性</p>
    </section>
  </div>
</template>
