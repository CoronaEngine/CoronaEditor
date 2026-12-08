<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { corona, type CameraInfo } from '../corona'

const props = defineProps<{ scene: number }>()
const emit = defineEmits<{ (e: 'changed'): void }>()

const cameras = ref<CameraInfo[]>([])
const selected = ref<number | null>(null)
const error = ref<string | null>(null)
const pose = reactive({ x: 0, y: 2, z: -5, fov: 60 })
const view = reactive({ width: 1280, height: 720 })
const vision = reactive({ render_mode: 'path_tracing', denoiser: 'scene', denoise: false })
const screenshotPath = ref('screenshot.png')
const screenshotStatus = ref<string | null>(null)
const capturing = ref(false)

function guard(action: () => void) {
  try {
    error.value = null
    action()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

function syncFromCamera() {
  const camera = cameras.value.find((c) => c.id === selected.value)
  if (!camera) return
  pose.x = camera.pose.position?.[0] ?? 0
  pose.y = camera.pose.position?.[1] ?? 0
  pose.z = camera.pose.position?.[2] ?? 0
  pose.fov = camera.pose.fov ?? 60
  view.width = camera.view.width ?? 1280
  view.height = camera.view.height ?? 720
  try {
    Object.assign(vision, corona.cameraVision(props.scene, camera.id))
  } catch {
    // Older bridge builds may not expose camera.vision; keep the local defaults.
  }
}

function pick(id: number) {
  selected.value = id
  syncFromCamera()
}

function load() {
  guard(() => {
    cameras.value = corona.listCameras(props.scene)
    if (selected.value === null && cameras.value.length) selected.value = cameras.value[0].id
    syncFromCamera()
  })
}

function createCamera() {
  guard(() => {
    const id = corona.createCamera(props.scene, {
      pose: { position: [pose.x, pose.y, pose.z], forward: [0, 0, 1], fov: pose.fov },
      view: { open: true, width: view.width, height: view.height },
    })
    selected.value = id
    load()
    emit('changed')
  })
}

function activate(id: number) {
  guard(() => {
    corona.setActiveCamera(props.scene, id)
    load()
    emit('changed')
  })
}

function applyPose() {
  if (selected.value === null) return
  guard(() => {
    corona.setCameraPose(props.scene, selected.value as number, {
      position: [pose.x, pose.y, pose.z],
      forward: [0, 0, 1],
      fov: pose.fov,
    })
    corona.setCameraView(props.scene, selected.value as number, {
      open: true,
      width: view.width,
      height: view.height,
    })
    load()
    emit('changed')
  })
}

function applyVision() {
  if (selected.value === null) return
  guard(() => {
    corona.setCameraVision(props.scene, selected.value as number, {
      render_mode: vision.render_mode,
      denoiser: vision.denoiser,
      denoise: vision.denoise,
    })
    load()
  })
}

async function captureScreenshot() {
  if (selected.value === null || capturing.value) return
  capturing.value = true
  screenshotStatus.value = '捕获中…'
  try {
    error.value = null
    const id = corona.requestScreenshot(props.scene, {
      path: screenshotPath.value,
      camera: selected.value,
    })
    const deadline = Date.now() + 15_000
    for (;;) {
      const state = corona.screenshotState(props.scene, id)
      if (state.done) {
        screenshotStatus.value = state.ok ? `已保存：${state.path}` : `失败：${state.status}`
        break
      }
      if (Date.now() > deadline) {
        screenshotStatus.value = '等待截图超时'
        break
      }
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
  } catch (e) {
    screenshotStatus.value = null
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    capturing.value = false
  }
}

onMounted(load)
</script>

<template>
  <div style="margin-bottom: 16px">
    <h2>相机</h2>
    <p v-if="error" class="banner">{{ error }}</p>

    <div class="list" style="max-height: 120px; margin-bottom: 8px">
      <div
        v-for="camera in cameras"
        :key="camera.id"
        class="row"
        :class="{ selected: camera.id === selected }"
        @click="pick(camera.id)"
      >
        <span>camera #{{ camera.id }}</span>
        <button v-if="!camera.active" @click.stop="activate(camera.id)">设为活动</button>
        <span v-else class="tag">active</span>
      </div>
      <p v-if="cameras.length === 0" class="muted">还没有相机</p>
    </div>

    <div class="field">
      <label>位置</label>
      <input v-model.number="pose.x" type="number" step="0.1" />
      <input v-model.number="pose.y" type="number" step="0.1" />
      <input v-model.number="pose.z" type="number" step="0.1" />
    </div>
    <div class="field">
      <label>FOV</label>
      <input v-model.number="pose.fov" type="number" step="1" />
      <input v-model.number="view.width" type="number" step="16" />
      <input v-model.number="view.height" type="number" step="16" />
    </div>

    <div class="field">
      <label>渲染</label>
      <select v-model="vision.render_mode">
        <option value="path_tracing">path tracing</option>
        <option value="restir">ReSTIR</option>
        <option value="ssat">SSAT</option>
        <option value="svgf">SVGF</option>
        <option value="progressive_path_tracing">progressive PT</option>
      </select>
      <select v-model="vision.denoiser">
        <option value="scene">scene</option>
        <option value="svgf">svgf</option>
        <option value="reblur">ReBLUR</option>
        <option value="relax">ReLAX</option>
      </select>
      <button @click="applyVision">应用</button>
    </div>

    <div class="field">
      <label>降噪</label>
      <input v-model="vision.denoise" type="checkbox" style="width: auto; justify-self: start" />
    </div>

    <div class="field">
      <label>截图</label>
      <input v-model="screenshotPath" type="text" />
      <button :disabled="selected === null || capturing" @click="captureScreenshot">截图</button>
    </div>
    <p v-if="screenshotStatus" class="muted">{{ screenshotStatus }}</p>

    <div class="toolbar">
      <button class="primary" @click="createCamera">新建相机</button>
      <button :disabled="selected === null" @click="applyPose">应用</button>
      <button @click="load">刷新</button>
    </div>
  </div>
</template>
