<script setup lang="ts">
import { ref } from 'vue'
import { corona } from '../corona'

const props = defineProps<{ scene: number; actor: number | null }>()

const path = ref('')
const volume = ref(1)
const loop = ref(false)
const spatial = ref(false)
const sound = ref<number | null>(null)
const count = ref(0)
const status = ref<string | null>(null)
const error = ref<string | null>(null)

function guard(action: () => void) {
  try {
    error.value = null
    action()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

function refreshCount() {
  guard(() => {
    count.value = corona.soundCount(props.scene)
  })
}

function play() {
  guard(() => {
    if (!path.value) {
      error.value = '请先填写音频文件路径'
      return
    }
    sound.value = corona.playSound(props.scene, {
      path: path.value,
      volume: volume.value,
      loop: loop.value,
      source: spatial.value && props.actor !== null ? props.actor : undefined,
    })
    status.value = `播放 #${sound.value}${spatial.value && props.actor !== null ? '（空间）' : ''}`
    refreshCount()
  })
}

function stop() {
  if (sound.value === null) return
  guard(() => {
    corona.stopSound(props.scene, sound.value as number)
    status.value = `已停止 #${sound.value}`
    sound.value = null
    refreshCount()
  })
}

refreshCount()
</script>

<template>
  <div>
    <p v-if="error" class="banner">{{ error }}</p>

    <section class="section">
      <div class="section__title">音频</div>
      <div class="field field--single">
        <span class="field__label">路径</span>
        <input class="input" v-model="path" type="text" placeholder="assets/sound.wav" />
      </div>
      <div class="field">
        <span class="field__label">音量</span>
        <input class="input" v-model.number="volume" type="number" min="0" max="8" step="0.1" />
        <label class="check">
          <input v-model="loop" type="checkbox" />
          循环
        </label>
        <label class="check">
          <input v-model="spatial" type="checkbox" :disabled="actor === null" />
          空间
        </label>
      </div>
      <div class="actions">
        <button class="btn btn--primary" @click="play">播放</button>
        <button class="btn" :disabled="sound === null" @click="stop">停止</button>
        <button class="btn" @click="refreshCount">刷新（{{ count }}）</button>
      </div>
      <p v-if="status" class="hint">{{ status }}</p>
    </section>
  </div>
</template>

