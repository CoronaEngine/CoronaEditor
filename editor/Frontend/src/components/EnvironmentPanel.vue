<script setup lang="ts">
import { continuousEdit } from '../core/continuousEdit'
import { recordEdit, type Edit } from '../core/operations'
import { computed, reactive, ref, shallowRef, watch } from 'vue'
import { corona, type SceneEnvironment } from '../corona'
import { describeError } from '../ui/errors'

const props = withDefaults(defineProps<{ scene: number; active?: boolean }>(), { active: true })
const emit = defineEmits<{
  (e: 'changed'): void
  (e: 'accepted', edits: Edit[]): void
}>()

type Patch = Partial<Omit<SceneEnvironment, 'authored_lighting'>>
const defaults = { sun_intensity: 200, sky_intensity: 300 }
const lights = [
  { key: 'sun_intensity', label: '太阳强度' },
  { key: 'sky_intensity', label: '天空强度' },
] as const
const angles = [
  { key: 'azimuth', label: '方位角', min: 0, max: 360 },
  { key: 'elevation', label: '高度角', min: -90, max: 90 },
] as const
const rad = Math.PI / 180
const form = reactive({ ...defaults, azimuth: 0, elevation: 0 })
const enabled = computed(() => form.sun_intensity > 0 || form.sky_intensity > 0)
const remembered = { ...defaults }
const confirmed = shallowRef<SceneEnvironment | null>(null)
const error = ref('')
const pending = ref(false)
let generation = 0
let queued: Patch | null = null
let writing: Promise<boolean> | null = null
let frame = 0
const lighting = continuousEdit()
const gesture = new Map<string, Edit>()

function finishGesture() {
  if (!gesture.size) return
  const edits = [...gesture.values()]
  gesture.clear()
  emit('accepted', edits)
}

function restore(state: SceneEnvironment) {
  for (const { key } of lights) {
    form[key] = state[key]
    if (state[key] > 0) remembered[key] = state[key]
  }
  let [x, y, z] = state.sun_direction
  if (Math.hypot(x, y, z) < 1e-5) x = y = z = 1
  form.azimuth = +((Math.atan2(x, z) / rad + 360) % 360).toFixed(2)
  form.elevation = +(Math.atan2(y, Math.hypot(x, z)) / rad).toFixed(2)
}

async function load() {
  const owner = ++generation
  confirmed.value = null
  error.value = ''
  try {
    const state = await corona.sceneEnvironment(props.scene)
    if (owner !== generation) return
    confirmed.value = state
    restore(state)
  } catch (reason) {
    if (owner === generation) error.value = describeError(reason)
  }
}

// Slider events share one request per frame. While a write is in flight, merge
// edits by field, keeping the latest direction and both independent intensities.
async function submit(scene: number, patch: Patch) {
  const record = recordEdit
  const before = confirmed.value
  return lighting.run({ documentId: scene, kind: 'environment' }, async (lease, collect) => {
    const result = lease ? await corona.setSceneEnvironment(scene, patch, lease)
      : await corona.setSceneEnvironment(scene, patch)
    const edits: Edit[] = (Object.keys(patch) as (keyof Patch)[]).filter(key =>
      JSON.stringify(before?.[key]) !== JSON.stringify(result[key])
    ).map(key => ({
      domain: 'scene', action: 'environment.update',
      target: { documentId: scene, property: key }, before: before?.[key], after: result[key],
    }))
    collect(edits)
    if (record === recordEdit && scene === props.scene) {
      for (const edit of edits) {
        const key = edit.target.property!
        const first = gesture.get(key)
        gesture.set(key, first ? { ...edit, before: first.before } : edit)
      }
    }
    return result
  })
}

async function drain(owner: number): Promise<boolean> {
  try {
    while (queued) {
      const patch: Patch = queued
      queued = null
      try {
        const result = await submit(props.scene, patch)
        if (owner !== generation) return false
        confirmed.value = result
        emit('changed')
      } catch (reason) {
        if (owner !== generation) return false
        if ((reason as { code?: string })?.code === 'CONFLICT') queued = null
        if (queued) {
          queued = Object.assign({}, patch, queued)
          continue
        }
        if (confirmed.value) restore(confirmed.value)
        error.value = describeError(reason)
        return false
      }
    }
    return true
  } finally {
    if (owner === generation) {
      writing = null
      pending.value = false
    }
  }
}

function sendPending(): Promise<boolean> {
  cancelAnimationFrame(frame)
  frame = 0
  if (!writing && queued) writing = drain(generation)
  return writing ?? Promise.resolve(true)
}

async function flush() {
  const owner = generation
  const ok = await sendPending()
  if (owner === generation) {
    await lighting.finish()
    if (owner === generation) finishGesture()
  }
  return ok
}

defineExpose({ flush, pending, reload: load })

function toggleEnvironment() {
  if (!confirmed.value || confirmed.value.authored_lighting) return
  // Submit both strengths together, including any pending direction edit.
  const strengths = enabled.value ? { sun_intensity: 0, sky_intensity: 0 } : remembered
  Object.assign(form, strengths)
  queued = { ...queued, ...strengths }
  error.value = ''
  pending.value = true
  void flush()
}

function edit(key: keyof typeof form, value: number) {
  if (!enabled.value || !confirmed.value || confirmed.value.authored_lighting || form[key] === value) return
  if (!Number.isFinite(Math.fround(value))) return
  error.value = ''
  form[key] = value
  queued ??= {}
  if (key === 'sun_intensity' || key === 'sky_intensity') {
    if (value > 0) remembered[key] = value
    queued[key] = value
  } else {
    const az = form.azimuth * rad
    const el = form.elevation * rad
    const horizontal = Math.cos(el)
    queued.sun_direction = [Math.sin(az) * horizontal, Math.sin(el), Math.cos(az) * horizontal]
  }
  pending.value = true
  if (!frame && !writing) frame = requestAnimationFrame(() => void sendPending())
}

function input(key: keyof typeof form, event: Event) {
  const field = event.target as HTMLInputElement
  const value = Math.max(Number(field.min), field.valueAsNumber)
  edit(key, field.max ? Math.min(Number(field.max), value) : value)
}

function commit(key: keyof typeof form, event: Event) {
  // A cleared number field is an intermediate input, never a request to switch off.
  const field = event.target as HTMLInputElement
  field.value = String(form[key])
  void flush()
}

// Keep remembered strengths when visiting another tab, but refresh the actual
// settings when returning to the panel after a script or another view edited them.
watch(() => props.scene, (scene, _, onCleanup) => {
  if (props.active) void load()
  onCleanup(() => {
    // Send a trailing drag value to its original scene before retiring this panel.
    cancelAnimationFrame(frame)
    if (queued) void submit(scene, queued).catch(() => {})
    gesture.clear()
    generation++
    frame = 0
    queued = null
    writing = null
    pending.value = false
    confirmed.value = null
    Object.assign(remembered, defaults)
  })
}, { immediate: true })

watch(() => props.active, active => {
  if (active && !pending.value) void load()
  if (!active) void flush()
})
</script>

<template>
  <div class="environment">
    <p v-if="error" class="banner" role="alert">{{ error }}</p>
    <button v-if="!confirmed && error" class="btn" @click="load">重新读取</button>
    <p v-else-if="!confirmed" class="empty">正在读取环境…</p>
    <p v-else-if="confirmed.authored_lighting" class="hint">
      当前场景使用导入的光照，程序化天空大气和太阳不可用。
    </p>
    <template v-else>
      <label class="check environment__toggle">
        <input
          type="checkbox" :checked="enabled" aria-label="启用太阳与天空大气"
          @change="toggleEnvironment"
        />
        启用太阳与天空大气
      </label>
      <section class="section">
        <div class="section__title">光照强度</div>
        <div v-for="{ key, label } in lights" :key="key" class="field">
          <span class="field__label">{{ label }}</span>
          <input
            type="range" min="0" :max="Math.max(1000, form[key])" step="1"
            :aria-label="label + '滑块'" :value="form[key]" :disabled="!enabled"
            @input="input(key, $event)" @change="flush"
          />
          <input
            class="input" type="number" min="0" step="any"
            :aria-label="label" :value="form[key]" :disabled="!enabled"
            @input="input(key, $event)" @change="commit(key, $event)"
          />
        </div>
      </section>
      <section class="section">
        <div class="section__title">太阳方向</div>
        <div v-for="{ key, label, min, max } in angles" :key="key" class="field">
          <span class="field__label">{{ label }} (°)</span>
          <input
            type="range" :min="min" :max="max" step="0.1"
            :aria-label="label + '滑块'" :value="form[key]" :disabled="!enabled"
            @input="input(key, $event)" @change="flush"
          />
          <input
            class="input" type="number" :min="min" :max="max" step="any"
            :aria-label="label" :value="form[key]" :disabled="!enabled"
            @input="input(key, $event)" @change="commit(key, $event)"
          />
        </div>
        <p class="hint">方位角从 +Z 转向 +X，高度角 0° 对应地平线。</p>
      </section>
    </template>
  </div>
</template>

<style scoped>
.environment__toggle {
  gap: 6px;
  padding: 6px 0;
  cursor: pointer;
  color: var(--c-text);
}

.field {
  grid-template-columns: 68px minmax(0, 1fr) 76px;
}

input[type='range'] {
  width: 100%;
  margin: 0;
  accent-color: var(--c-accent);
}

input:disabled {
  opacity: 0.55;
}

input[type='range']:enabled,
input[type='checkbox'] {
  cursor: pointer;
}

.hint {
  margin-top: 5px;
}
</style>
