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
  <div>
    <p v-if="error" class="banner">{{ error }}</p>

    <section class="section">
      <div class="section__title">资产</div>
      <div class="field field--single">
        <span class="field__label">模型路径</span>
        <input class="input" v-model="path" type="text" />
      </div>
      <div class="actions">
        <button class="btn btn--primary" :disabled="busy" @click="importAndCreate">
          {{ busy ? '处理中…' : '导入模型并创建 Actor' }}
        </button>
        <span v-if="status" class="hint">{{ status }}</span>
      </div>
    </section>
  </div>
</template>


