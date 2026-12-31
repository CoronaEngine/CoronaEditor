<script setup lang="ts">
import { ref } from 'vue'
import { useModelImport } from '../useModelImport'

const props = defineProps<{ scene: number }>()
const emit = defineEmits<{ (e: 'changed'): void }>()

const path = ref('assets/wolf/fbx/Wolf.fbx')
const busy = ref(false)
const { run, status: progress, cancel, cancellable } = useModelImport(() => props.scene)
const status = ref<string | null>(null)
const error = ref<string | null>(null)

async function importAndCreate() {
  if (!path.value || busy.value) return
  busy.value = true
  error.value = null
  status.value = null
  try {
    if (await run(props.scene, path.value) === null) {
      status.value = '已取消'
      return
    }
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
        <button v-if="cancellable" class="btn" @click="cancel">取消</button>
        <span v-if="progress || status" class="hint" role="status">{{ progress || status }}</span>
      </div>
    </section>
  </div>
</template>


