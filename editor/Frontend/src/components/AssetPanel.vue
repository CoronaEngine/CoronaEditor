<script setup lang="ts">
import { ref } from 'vue'
import { importModelAndCreateActor } from '../corona'

const props = defineProps<{ scene: number }>()
const emit = defineEmits<{ (e: 'changed'): void }>()

const path = ref('assets/wolf/fbx/Wolf.fbx')
const busy = ref(false)
const status = ref<string | null>(null)
const error = ref<string | null>(null)

async function importAndCreate() {
  if (!path.value) return
  busy.value = true
  error.value = null
  status.value = '导入中…'
  try {
    await importModelAndCreateActor(props.scene, path.value)
    status.value = '完成'
    emit('changed')
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
    status.value = null
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div style="margin-bottom: 16px">
    <h2>资产</h2>
    <div class="field">
      <label>模型路径</label>
      <input v-model="path" type="text" style="grid-column: span 3" />
    </div>
    <div class="toolbar">
      <button class="primary" :disabled="busy" @click="importAndCreate">
        {{ busy ? '处理中…' : '导入模型并创建 Actor' }}
      </button>
      <span v-if="status" class="muted">{{ status }}</span>
    </div>
    <p v-if="error" class="banner">{{ error }}</p>
  </div>
</template>
