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
// 视口是透明的，鼠标落在没有面板的区域时拖动即可绕原点旋转，滚轮拉近/拉远。
const orbit = {
  target: [0, 0, 0] as [number, number, number],
  distance: 5,
  yaw: 0.6,
  pitch: 0.25,
  fov: 60,
}
let dragging = false
let lastX = 0
let lastY = 0
let orbitPending = false

function orbitCameraId(scene: number): number | null {
  const cameras = corona.listCameras(scene)
  const active = cameras.find((camera) => camera.active) ?? cameras[0]
  return active ? active.id : null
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
    const { target, distance, yaw, pitch, fov } = orbit
    const cp = Math.cos(pitch)
    const position: [number, number, number] = [
      target[0] + distance * cp * Math.sin(yaw),
      target[1] + distance * Math.sin(pitch),
      target[2] + distance * cp * Math.cos(yaw),
    ]
    const dx = target[0] - position[0]
    const dy = target[1] - position[1]
    const dz = target[2] - position[2]
    const length = Math.hypot(dx, dy, dz) || 1
    corona.setCameraPose(scene, camera, {
      position,
      forward: [dx / length, dy / length, dz / length],
      world_up: [0, 1, 0],
      fov,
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

function onPointerDown(event: PointerEvent) {
  if (event.button !== 0) return
  dragging = true
  lastX = event.clientX
  lastY = event.clientY
  ;(event.target as Element).setPointerCapture?.(event.pointerId)
}

function onPointerMove(event: PointerEvent) {
  if (!dragging) return
  orbit.yaw -= (event.clientX - lastX) * 0.01
  orbit.pitch = Math.max(-1.4, Math.min(1.4, orbit.pitch - (event.clientY - lastY) * 0.01))
  lastX = event.clientX
  lastY = event.clientY
  scheduleOrbit()
}

function onPointerUp() {
  dragging = false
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
