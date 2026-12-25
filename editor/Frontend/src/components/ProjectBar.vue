<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { project, pickPath } from '../corona'
import { errorText } from '../ui/errors'

// The page never touches the filesystem: it posts a signal, `embedded_python` parses or writes
// the archive and the engine builds the scene. These buttons only forward the outcome to the
// status bar through the `status` event — the editor shell owns where it is displayed.
const props = defineProps<{
  dirty?: boolean
  disabled?: boolean
  pendingEdits?: boolean
  editRevision?: number
  beforeSave?: () => Promise<boolean>
}>()

const emit = defineEmits<{
  (event: 'opened', scene: number, isProject: boolean): void
  (event: 'closed'): void
  (event: 'saved'): void
  (event: 'status', payload: { tone: 'info' | 'success' | 'error'; text: string }): void
}>()

const busy = ref(false)
const openedName = ref('')
const diagnostics = ref<Array<{ code?: string; message?: string }>>([])

const canAct = computed(() => !busy.value && !props.disabled)

onMounted(() => {
  // The start page may have created/opened the project before this component mounts.
  void (async () => {
    try {
      const current = (await project.current()) as { name?: string } | null
      if (current?.name) openedName.value = current.name
    } catch {
      // No active project (or an older runtime without project.current).
    }
  })()
})

async function run(label: string, action: () => Promise<unknown>, quiet = false): Promise<boolean> {
  if (busy.value) return false
  busy.value = true
  if (!quiet) emit('status', { tone: 'info', text: `${label}中…` })
  try {
    const result = (await action()) as {
      scene?: number
      name?: string
      archive_type?: string
      diagnostics?: Array<{ code?: string; message?: string }>
    }
    diagnostics.value = result.diagnostics ?? []
    openedName.value = result.name ?? result.archive_type ?? openedName.value
    if (!quiet) emit('status', { tone: 'success', text: `${label}完成` })
    if (typeof result.scene === 'number') emit('opened', result.scene, !result.archive_type)
    return true
  } catch (reason) {
    emit('status', { tone: 'error', text: errorText(reason) })
    return false
  } finally {
    busy.value = false
  }
}

const openProject = async (): Promise<void> => {
  if (props.dirty && !window.confirm('有未保存的改动，仍要打开其他工程吗？')) return
  const chosen = await pickPath('打开项目文件夹', '', true)
  if (!chosen) return
  await run('打开项目', () => project.open(chosen))
}

const importScene = async (): Promise<void> => {
  const chosen = await pickPath('导入场景', '*.xml,*.pbrt,*.snapshot.json')
  if (!chosen) return
  await run('导入场景', () => project.importScene(chosen))
}

const saveProject = async (quiet = false): Promise<boolean> => {
  if (props.pendingEdits) {
    if (!quiet) emit('status', { tone: 'info', text: '正在创建相机，请稍后保存' })
    return false
  }
  if (await props.beforeSave?.() === false) {
    if (!quiet) emit('status', { tone: 'error', text: '环境设置未能应用，已取消保存' })
    return false
  }
  const revision = props.editRevision
  const saved = await run('保存', () => project.save(), quiet)
  if (saved && (props.pendingEdits || revision !== props.editRevision)) {
    if (!quiet) emit('status', { tone: 'info', text: '保存期间有新改动，请再次保存' })
    return false
  }
  if (saved) emit('saved')
  return saved
}
const closeProject = async (): Promise<void> => {
  if (props.dirty && !window.confirm('有未保存的改动，仍要关闭工程吗？')) return
  await run('关闭', async () => {
    await project.close()
    openedName.value = ''
    diagnostics.value = []
    emit('closed')
    return { name: '' }
  })
}

defineExpose({ save: saveProject })
</script>

<template>
  <div class="topbar__actions">
    <button class="btn" :disabled="!canAct" @click="openProject">打开项目</button>
    <button class="btn" :disabled="!canAct" @click="importScene">导入场景</button>
    <button class="btn" :disabled="!canAct || !openedName || pendingEdits" @click="saveProject()">保存</button>
    <button class="btn" :disabled="!canAct || !openedName" @click="closeProject">关闭</button>
    <span v-if="openedName" class="topbar__project" :title="openedName">{{ openedName }}</span>
    <span
      v-if="diagnostics.length"
      class="topbar__diag"
      :title="diagnostics.map((item) => item.message).join('\n')"
    >
      {{ diagnostics.length }} 条诊断
    </span>
  </div>
</template>
