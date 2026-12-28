<script setup lang="ts">
import { onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { corona, project, type CameraInfo } from '../corona'
import { describeError } from '../ui/errors'

const [LocalPanel] = Object.values(import.meta.glob<import('vue').Component>('./RenderDebug.local.vue', {
  eager: true, import: 'default',
}))

const props = defineProps<{ scene: number }>()
const moveSpeed = defineModel<number>('moveSpeed')

function changeMoveSpeed(event: Event) {
  const input = event.target as HTMLInputElement
  if (Number.isFinite(input.valueAsNumber) && input.valueAsNumber >= Number(input.min)) {
    moveSpeed.value = input.valueAsNumber
  } else {
    input.value = String(moveSpeed.value)
  }
}
const emit = defineEmits<{
  (e: 'changed'): void
  (e: 'creating', request: Promise<number>): void
}>()

const cameras = ref<CameraInfo[]>([])
const selected = ref<number | null>(null)
const error = ref<string | null>(null)
const pose = reactive({ x: 0, y: 2, z: -5, fov: 60 })
const view = reactive({ width: 1280, height: 720 })
const vision = reactive({ render_mode: 'path_tracing', denoiser: 'scene', denoise: false })
const screenshotPath = ref('screenshot.png')
const screenshotStatus = ref<string | null>(null)
const capturing = ref(false)
let generation = 0
let revision = 0

// A late result must not discard a newer selection or an edited form.
watch([pose, view, vision], () => { revision++ }, { flush: 'sync' })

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
  revision++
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

function refresh() {
  guard(() => {
    cameras.value = corona.listCameras(props.scene)
    if (selected.value === null && !revision && cameras.value.length) pick(cameras.value[0].id)
  })
}

defineExpose({ refresh })

async function createCamera() {
  const scene = props.scene
  const owner = generation
  const intent = ++revision
  error.value = null
  try {
    // Every click represents an edit, even when another creation is pending.
    const request = corona.createCamera(scene, {
      pose: { position: [pose.x, pose.y, pose.z], forward: [0, 0, 1], fov: pose.fov },
      view: { open: true, width: view.width, height: view.height },
    })
    emit('creating', request)
    const id = await request
    if (generation !== owner) return
    cameras.value = corona.listCameras(scene)
    if (revision === intent) pick(id)
  } catch (reason) {
    if (generation === owner) error.value = describeError(reason)
  }
}

function activate(id: number) {
  guard(() => {
    corona.setActiveCamera(props.scene, id)
    load()
    emit('changed')
  })
}

function removeCamera(id: number) {
  if (!window.confirm(`删除 camera #${id}？`)) return
  guard(() => {
    corona.destroyCamera(props.scene, id)
    if (selected.value === id) selected.value = null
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
    let path = screenshotPath.value.trim()
    if (!path) throw new Error('截图路径不能为空')
    // Relative paths belong to the project, not the engine's working directory.
    if (!/^(?:[A-Za-z]:[\\/]|\\\\|\/)/.test(path)) {
      const current = (await project.current()) as { project_path?: string } | null
      if (current?.project_path) {
        path = `${current.project_path.replace(/[\\/]+$/, '')}\\${path.replace(/^[\\/]+/, '')}`
      }
    }
    if (!/\.[A-Za-z0-9]+$/.test(path)) path += '.png'
    screenshotPath.value = path
    const id = corona.requestScreenshot(props.scene, {
      path,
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

watch(() => props.scene, () => {
  generation++
  revision = 0
  selected.value = null
  load()
}, { flush: 'sync' })
onBeforeUnmount(() => { generation++ })
onMounted(load)
</script>

<template>
  <div>
    <p v-if="error" class="banner">{{ error }}</p>

    <section class="section">
      <div class="section__title">相机</div>
      <div class="list">
        <div
          v-for="camera in cameras"
          :key="camera.id"
          class="row"
          :class="{ 'row--selected': camera.id === selected }"
          @click="pick(camera.id)"
        >
          <span class="row__name">camera #{{ camera.id }}</span>
          <button
            v-if="!camera.active"
            class="icon-btn icon-btn--text"
            @click.stop="activate(camera.id)"
          >设为活动</button>
          <span v-else class="badge">active</span>
          <button
            class="icon-btn icon-btn--text"
            title="删除相机"
            @click.stop="removeCamera(camera.id)"
          >删除</button>
        </div>
        <p v-if="cameras.length === 0" class="empty">还没有相机</p>
      </div>
    </section>

    <section class="section">
      <div class="section__title">变换</div>
      <div class="field">
        <span class="field__label">位置</span>
        <label class="axis">
          <i class="axis__key">X</i>
          <input v-model.number="pose.x" type="number" step="0.1" />
        </label>
        <label class="axis">
          <i class="axis__key">Y</i>
          <input v-model.number="pose.y" type="number" step="0.1" />
        </label>
        <label class="axis">
          <i class="axis__key">Z</i>
          <input v-model.number="pose.z" type="number" step="0.1" />
        </label>
      </div>
      <div class="field">
        <span class="field__label">视图</span>
        <label class="axis">
          <i class="axis__key">FOV</i>
          <input v-model.number="pose.fov" type="number" step="1" />
        </label>
        <label class="axis">
          <i class="axis__key">W</i>
          <input v-model.number="view.width" type="number" step="16" />
        </label>
        <label class="axis">
          <i class="axis__key">H</i>
          <input v-model.number="view.height" type="number" step="16" />
        </label>
      </div>
      <label class="field field--wide" title="调整 WASD、Q/E 和滚轮推拉速度">
        <span class="field__label">移动速度</span>
        <input class="input" name="move-speed" type="number" step="0.01" min="0.01"
          :value="moveSpeed" @change="changeMoveSpeed" @keydown.enter.prevent="($event.target as HTMLInputElement).blur()" />
        <span class="hint">单位/秒</span>
      </label>
    </section>

    <section class="section">
      <div class="section__title">渲染</div>
      <div class="field field--wide">
        <span class="field__label">渲染</span>
        <select class="select" v-model="vision.render_mode">
          <option value="path_tracing">path tracing</option>
          <option value="restir">ReSTIR</option>
          <option value="ssat">SSAT</option>
          <option value="progressive_path_tracing">progressive PT</option>
        </select>
        <select class="select" v-model="vision.denoiser">
          <option value="scene">scene</option>
          <option value="reblur">ReBLUR</option>
          <option value="relax">ReLAX</option>
        </select>
      </div>
      <div class="actions">
        <label class="check">
          <input v-model="vision.denoise" type="checkbox" />
          降噪
        </label>
        <button class="btn" @click="applyVision">应用</button>
      </div>
    </section>

    <component v-if="LocalPanel && selected !== null" :is="LocalPanel"
      :key="selected" :scene="scene" :camera="selected" :vision="vision" />

    <section class="section">
      <div class="section__title">截图</div>
      <div class="field field--single">
        <span class="field__label">路径</span>
        <input class="input" v-model="screenshotPath" type="text" />
      </div>
      <div class="actions">
        <button class="btn" :disabled="selected === null || capturing" @click="captureScreenshot">
          截图
        </button>
        <span v-if="screenshotStatus" class="hint">{{ screenshotStatus }}</span>
      </div>
    </section>

    <div class="actions">
      <button class="btn btn--primary" @click="createCamera">新建相机</button>
      <button class="btn" :disabled="selected === null" @click="applyPose">应用</button>
      <button class="btn" @click="load">刷新</button>
    </div>
  </div>
</template>

