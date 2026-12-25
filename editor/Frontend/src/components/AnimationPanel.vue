<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { corona, project, type AnimationDefault, type AnimationClipInfo, type AnimationState } from '../corona'

const props = defineProps<{ scene: number; actor: number | null }>()
const emit = defineEmits<{ (e: 'changed'): void }>()

const state = ref<AnimationState | null>(null)
const clips = ref<AnimationClipInfo[]>([])
const selectedClip = ref('')
const loop = ref(true)
const speed = ref(1)
const defaultConfig = ref<AnimationDefault>({ clip: '', loop: true, speed: 1 })
const status = ref('')
const error = ref<string | null>(null)

let timer = 0
let loadToken = 0

async function guard(action: (scene: number, actor: number) => Promise<void>) {
  if (props.actor === null) return
  const token = loadToken
  try {
    error.value = null
    await action(props.scene, props.actor)
  } catch (reason) {
    if (token !== loadToken) return
    error.value = reason instanceof Error ? reason.message : String(reason)
  }
}

let refreshing = false
async function refreshState() {
  const token = loadToken
  if (refreshing) return
  if (props.actor === null) {
    state.value = null
    clips.value = []
    return
  }
  try {
    refreshing = true
    const next = await corona.animationState(props.scene, props.actor)
    if (token !== loadToken) return
    state.value = next
    clips.value = next.clips ?? []
    if (!selectedClip.value && clips.value.length) {
      const current = next.current_clip
      selectedClip.value = clips.value.some((clip) => clip.id === current)
        ? current
        : clips.value[0].id
    }
  } catch (reason) {
    if (token !== loadToken) return
    state.value = null
    clips.value = []
    error.value = reason instanceof Error ? reason.message : String(reason)
  } finally {
    refreshing = false
  }
}

async function load() {
  const token = ++loadToken
  selectedClip.value = ''
  state.value = null
  clips.value = []
  error.value = null
  status.value = ''
  if (props.actor === null) return
  try {
    const info = await corona.actorInfo(props.scene, props.actor)
    if (token !== loadToken) return
    const config = await project.actorAnimationGet(props.scene, info.guid)
    if (token !== loadToken) return
    defaultConfig.value = config
    selectedClip.value = config.clip
    loop.value = config.loop
    speed.value = config.speed
  } catch {
    // External scenes have no project archive; preview still works with local defaults.
  }
  if (token !== loadToken) return
  refreshState()
}

function applyLiveSettings() {
  if (props.actor === null) return
  if (state.value?.load_status !== 'ready') return
  guard(async (scene, actor) => {
    await corona.setAnimationLoop(scene, actor, loop.value)
    await corona.setAnimationSpeed(scene, actor, Number(speed.value))
  })
}

function play() {
  if (props.actor === null || !selectedClip.value) return
  guard(async (scene, actor) => {
    await corona.setAnimationLoop(scene, actor, loop.value)
    await corona.setAnimationSpeed(scene, actor, Number(speed.value))
    await corona.playAnimation(scene, actor, selectedClip.value, 0.2)
    refreshState()
  })
}

function togglePause() {
  if (props.actor === null || !state.value) return
  guard(async (scene, actor) => {
    await corona.pauseAnimation(scene, actor, !state.value?.paused)
    refreshState()
  })
}

function stop() {
  if (props.actor === null) return
  guard(async (scene, actor) => {
    await corona.stopAnimation(scene, actor)
    refreshState()
  })
}

async function saveDefault() {
  const token = loadToken
  if (props.actor === null) return
  try {
    error.value = null
    const info = await corona.actorInfo(props.scene, props.actor)
    if (token !== loadToken) return
    const saved = await project.actorAnimationSet(props.scene, info.guid, {
      clip: selectedClip.value,
      loop: loop.value,
      speed: Number(speed.value),
    })
    if (token !== loadToken) return
    defaultConfig.value = saved
    status.value = saved.clip ? '默认动画已保存' : '已清除默认动画'
    emit('changed')
  } catch (reason) {
    if (token !== loadToken) return
    error.value = reason instanceof Error ? reason.message : String(reason)
  }
}

watch(() => [props.scene, props.actor], () => { void load() })

onMounted(() => {
  void load()
  timer = window.setInterval(refreshState, 250)
})

onBeforeUnmount(() => {
  loadToken++
  window.clearInterval(timer)
})
</script>

<template>
  <div>
    <p v-if="error" class="banner">{{ error }}</p>
    <p v-if="actor === null" class="empty">在层级里选中一个 Actor 来预览动画</p>
    <template v-else>
      <section class="section">
        <div class="section__title">动画片段</div>
        <p v-if="state && state.load_status === 'loading'" class="hint">
          模型动画加载中…
        </p>
        <p v-else-if="state && state.load_status === 'error'" class="banner">
          {{ state.load_error || '动画加载失败' }}
        </p>
        <p v-else-if="clips.length === 0" class="empty">这个模型没有动画片段</p>
        <div v-else class="field field--single">
          <select v-model="selectedClip" class="select">
            <option v-for="clip in clips" :key="clip.id" :value="clip.id">
              {{ clip.name || clip.id }} · {{ clip.duration_seconds.toFixed(2) }}s
            </option>
          </select>
        </div>
        <div class="actions">
          <button class="btn btn--primary" :disabled="!selectedClip" @click="play">播放</button>
          <button class="btn" :disabled="!state || state.load_status !== 'ready'" @click="togglePause">
            {{ state?.paused ? '继续' : '暂停' }}
          </button>
          <button class="btn" :disabled="!state" @click="stop">停止</button>
        </div>
        <p v-if="state" class="hint">
          当前：{{ state.current_clip || '—' }} · {{ state.time_seconds.toFixed(2) }}s
          <template v-if="state.paused"> · 暂停</template>
          <template v-if="state.finished"> · 已结束</template>
        </p>
      </section>

      <section class="section">
        <div class="section__title">播放设置</div>
        <div class="actions">
          <label class="check">
            <input v-model="loop" type="checkbox" @change="applyLiveSettings" />
            循环
          </label>
          <label class="axis">
            <i class="axis__key">速度</i>
            <input v-model.number="speed" type="number" step="0.1" min="0" @change="applyLiveSettings" />
          </label>
        </div>
        <p class="hint">设置会立即作用于预览。</p>
      </section>

      <section class="section">
        <div class="section__title">默认动画</div>
        <p class="hint">
          {{ defaultConfig.clip ? `当前：${defaultConfig.clip}` : '尚未设置默认动画' }}
        </p>
        <div class="actions">
          <button class="btn" :disabled="!selectedClip" @click="saveDefault">把当前选择设为默认</button>
        </div>
        <p v-if="status" class="hint">{{ status }}</p>
      </section>
    </template>
  </div>
</template>
