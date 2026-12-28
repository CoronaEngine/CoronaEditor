<script setup lang="ts">
import type { EditLease } from '../core/actorLease'
import { recordEdit, type Edit } from '../core/operations'
import { registerSelection } from '../core/context'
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
  (e: 'accepted', edits: Edit[]): void
  (e: 'creating', request: Promise<number>): void
}>()

const cameras = ref<CameraInfo[]>([])
const selected = ref<number | null>(null)
registerSelection('camera', () => ({ cameraId: selected.value }))
const error = ref<string | null>(null)
const pose = reactive({ x: 0, y: 2, z: -5, fov: 60 })
let displayedPose = { ...pose }
const view = reactive({ width: 1280, height: 720 })
const vision = reactive({ render_mode: 'path_tracing', denoiser: 'scene', denoise: false })
const screenshotPath = ref('screenshot.png')
const screenshotStatus = ref<string | null>(null)
const capturing = ref(false)
let generation = 0
let revision = 0

// A late result must not discard a newer selection or an edited form.
watch([pose, view, vision], () => { revision++ }, { flush: 'sync' })

async function guard(action: () => Promise<void>) {
  const owner = generation
  try {
    error.value = null
    await action()
  } catch (e) {
    if (generation === owner) error.value = e instanceof Error ? e.message : String(e)
  }
}

function syncFromCamera() {
  const camera = cameras.value.find((c) => c.id === selected.value)
  if (!camera) return
  pose.x = camera.pose.position?.[0] ?? 0
  pose.y = camera.pose.position?.[1] ?? 0
  pose.z = camera.pose.position?.[2] ?? 0
  pose.fov = camera.pose.fov ?? 60
  displayedPose = { ...pose }
  view.width = camera.view.width ?? 1280
  view.height = camera.view.height ?? 720
  if (camera.vision) Object.assign(vision, camera.vision)
}

function pick(id: number) {
  revision++
  selected.value = id
  syncFromCamera()
}

let latestList = 0
async function readList() {
  const owner = generation, ticket = ++latestList
  const rows = await corona.listCameras(props.scene)
  if (generation !== owner || ticket !== latestList) return false
  cameras.value = rows
  return true
}

function load() {
  const intent = revision
  return guard(async () => {
    if (!await readList() || intent !== revision) return
    if (selected.value === null && cameras.value.length) selected.value = cameras.value[0].id
    syncFromCamera()
  })
}

function refresh() {
  return guard(async () => {
    if (!await readList()) return
    if (selected.value === null && !revision && cameras.value.length) pick(cameras.value[0].id)
  })
}

defineExpose({ refresh, reload: load })

function accepted(record: typeof recordEdit, edits: Edit[], lease: EditLease) {
  record.group(edits, lease)
  if (record === recordEdit) emit('accepted', edits)
}

async function createCamera() {
  const scene = props.scene
  const owner = generation
  const intent = ++revision
  error.value = null
  try {
    // Every click represents an edit, even when another creation is pending.
    const desc = {
      pose: { position: [pose.x, pose.y, pose.z], forward: [0, 0, 1], fov: pose.fov },
      view: { open: true, width: view.width, height: view.height },
    }
    const request = corona.createCamera(scene, desc)
    emit('creating', request)
    const id = await request
    if (generation !== owner) return
    if (revision === intent) selected.value = id
    if (await readList() && revision === intent) syncFromCamera()
  } catch (reason) {
    if (generation === owner) error.value = describeError(reason)
  }
}

function activate(id: number) {
  const owner = generation
  guard(async () => {
    const record = recordEdit
    const scene = props.scene
    await record.withResource({ documentId: scene, kind: 'camera' }, async lease => {
      const before = (await corona.listCameras(scene)).find(camera => camera.active)?.id
      await corona.setActiveCamera(scene, id, lease)
      accepted(record, [{ domain: 'scene', action: 'camera.activate', target: { documentId: scene, objectId: id }, before, after: id }], lease)
    })
    if (owner !== generation) return
    await load()
    if (owner !== generation) return
    emit('changed')
  })
}

function removeCamera(id: number) {
  if (!window.confirm(`删除 camera #${id}？`)) return
  const owner = generation
  guard(async () => {
    const record = recordEdit
    const scene = props.scene
    await record.withResource({ documentId: scene, kind: 'camera' }, async lease => {
      const before = (await corona.listCameras(scene)).find(camera => camera.id === id)
      await corona.destroyCamera(scene, id, lease)
      record({ domain: 'scene', action: 'camera.delete', target: { documentId: scene, objectId: id }, before }, lease)
    })
    if (owner !== generation) return
    if (selected.value === id) selected.value = null
    await load()
    if (owner !== generation) return
    emit('changed')
  })
}

function applyPose() {
  if (selected.value === null) return
  const owner = generation
  guard(async () => {
    const scene = props.scene, camera = selected.value as number
    const size = { open: true, width: view.width, height: view.height }
    const record = recordEdit
    const target = { documentId: scene, objectId: camera }
    const submitted = { ...pose }
    const baseline = displayedPose
    await record.withResource({ ...target, kind: 'camera' }, async lease => {
      // Viewport navigation can change the active pose while this form is open.
      const before = (await corona.listCameras(scene)).find(c => c.id === camera)
      if (owner !== generation || record !== recordEdit || camera !== selected.value) return
      if (!before) throw Error('相机已被移除，请刷新相机列表')
      const coordinate = (key: 'x' | 'y' | 'z', index: number) =>
        submitted[key] === baseline[key] ? before.pose.position?.[index] ?? submitted[key] : submitted[key]
      const next: CameraInfo['pose'] = {
        ...before.pose,
        position: [coordinate('x', 0), coordinate('y', 1), coordinate('z', 2)],
        fov: submitted.fov === baseline.fov ? before.pose.fov ?? submitted.fov : submitted.fov,
      }
      await corona.setCameraPose(scene, camera, next, lease)
      const changes: Edit[] = [{ domain: 'scene', action: 'camera.pose',
        target: { ...target, property: 'pose' }, before: before?.pose, after: next }]
      try {
        if (owner !== generation) return
        await corona.setCameraView(scene, camera, size, lease)
        changes.push({ domain: 'scene', action: 'camera.view',
          target: { ...target, property: 'view' }, before: before?.view, after: size })
      } finally {
        accepted(record, changes, lease)
      }
    })
    if (owner !== generation) return
    await load()
    if (owner !== generation) return
    emit('changed')
  })
}

function applyVision() {
  if (selected.value === null) return
  const owner = generation
  guard(async () => {
    const record = recordEdit
    const scene = props.scene, camera = selected.value as number
    const before = cameras.value.find(c => c.id === camera)?.vision
    const settings = {
      render_mode: vision.render_mode,
      denoiser: vision.denoiser,
      denoise: vision.denoise,
    }
    await record.withResource({ documentId: scene, kind: 'camera', objectId: camera }, async lease => {
      await corona.setCameraVision(scene, camera, settings, lease)
      accepted(record, [{ domain: 'scene', action: 'camera.vision',
        target: { documentId: scene, objectId: camera }, before, after: settings }], lease)
    })
    if (owner === generation) emit('changed')
    if (owner === generation) await load()
  })
}

async function captureScreenshot() {
  if (selected.value === null || capturing.value) return
  const owner = generation, scene = props.scene, camera = selected.value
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
    if (owner !== generation) return
    const record = recordEdit
    const id = await corona.requestScreenshot(scene, {
      path,
      camera,
    })
    const deadline = Date.now() + 15_000
    while (owner === generation) {
      const state = await corona.screenshotState(scene, id)
      if (owner !== generation) return
      if (state.done) {
        record({ domain: 'scene', action: state.ok ? 'camera.screenshot' : 'camera.screenshot.error',
          target: { documentId: scene, objectId: camera }, after: path.split(/[\\/]/).pop() })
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
    if (owner !== generation) return
    screenshotStatus.value = null
    if (generation === owner) error.value = e instanceof Error ? e.message : String(e)
  } finally {
    if (owner === generation) capturing.value = false
  }
}

watch(() => props.scene, () => {
  generation++
  revision = 0
  capturing.value = false
  screenshotStatus.value = null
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

