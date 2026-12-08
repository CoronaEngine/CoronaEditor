<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { project, pickPath } from '../corona'

// The page never touches the filesystem: it posts a signal, `embedded_python` parses or writes
// the archive and the engine builds the scene. This bar only shows the outcome.
const emit = defineEmits<{ (event: 'opened', scene: number): void; (event: 'closed'): void }>()

const path = ref('')
const busy = ref(false)
const status = ref('')
const error = ref<string | null>(null)
const openedName = ref('')
const diagnostics = ref<Array<{ code?: string; message?: string }>>([])

const canAct = computed(() => !busy.value)

onMounted(() => {
  // The start page may have created/opened the project before this bar mounts.
  void (async () => {
    try {
      const current = (await project.current()) as { name?: string } | null
      if (current?.name) openedName.value = current.name
    } catch {
      // No active project (or an older runtime without project.current).
    }
  })()
})

function describe(reason: unknown): string {
  if (reason && typeof reason === 'object' && 'message' in reason) {
    return String((reason as { message: unknown }).message)
  }
  return String(reason)
}

async function run(label: string, action: () => Promise<unknown>): Promise<void> {
  if (busy.value) return
  busy.value = true
  error.value = null
  try {
    const result = (await action()) as {
      scene?: number
      name?: string
      archive_type?: string
      diagnostics?: Array<{ code?: string; message?: string }>
    }
    diagnostics.value = result.diagnostics ?? []
    openedName.value = result.name ?? result.archive_type ?? openedName.value
    status.value = `${label}完成`
    if (typeof result.scene === 'number') emit('opened', result.scene)
  } catch (reason) {
    const code = (reason as { code?: string }).code
    error.value = code ? `${code}：${describe(reason)}` : describe(reason)
    status.value = ''
  } finally {
    busy.value = false
  }
}

const openProject = () => run('打开项目', () => project.open(path.value.trim()))
const importScene = () => run('导入场景', () => project.importScene(path.value.trim()))

// 原生对话框选中的是文件：项目档选 scene.ini，外部场景选 .xml / .pbrt。按扩展名决定走哪条。
async function browse(): Promise<void> {
  const chosen = await pickPath('打开场景', 'scene.ini,*.xml,*.pbrt,*.snapshot.json')
  if (!chosen) return
  path.value = chosen
  if (/\.(xml|pbrt|snapshot\.json)$/i.test(chosen)) {
    await importScene()
  }
}
const saveProject = () => run('保存', () => project.save())
const closeProject = () =>
  run('关闭', async () => {
    await project.close()
    openedName.value = ''
    diagnostics.value = []
    emit('closed')
    return { name: '' }
  })
</script>

<template>
  <div class="project-bar">
    <input
      v-model="path"
      class="path"
      type="text"
      spellcheck="false"
      placeholder="项目目录，或 .xml / .pbrt / .snapshot.json 路径"
      :disabled="busy"
      @keydown.enter="openProject"
    />
    <button :disabled="!canAct" @click="browse">浏览…</button>
    <button :disabled="!canAct || !path.trim()" @click="openProject">打开项目</button>
    <button :disabled="!canAct || !path.trim()" @click="importScene">导入场景</button>
    <button :disabled="!canAct || !openedName" @click="saveProject">保存</button>
    <button :disabled="!canAct || !openedName" @click="closeProject">关闭</button>
    <span v-if="openedName" class="name">{{ openedName }}</span>
    <span v-if="diagnostics.length" class="diag" :title="diagnostics.map((d) => d.message).join('\n')">
      {{ diagnostics.length }} 条诊断
    </span>
    <span v-if="busy" class="muted">处理中…</span>
    <span v-else-if="error" class="error">{{ error }}</span>
    <span v-else-if="status" class="muted">{{ status }}</span>
  </div>
</template>

<style scoped>
.project-bar {
  /* 顶栏是 `position: fixed`（styles.css:229），这一条也必须 fixed，否则它会成为文档流第一个
     元素、落到 y=0 被顶栏盖住，只剩右边的按钮露出来。 */
  position: fixed;
  top: 36px;
  left: 0;
  right: 0;
  z-index: 4;
  display: flex;
  align-items: center;
  gap: 8px;
  height: 30px;
  padding: 0 10px;
  background: rgba(20, 23, 38, 0.96);
  border-bottom: 2px solid #2b3350;
  font-size: 12px;
}

.path {
  flex: 1 1 320px;
  min-width: 180px;
  padding: 4px 10px;
  border: 2px solid #3d476b;
  border-radius: 10px;
  background: #151a2b;
  color: inherit;
  font: inherit;
  outline: none;
}

.path:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px rgba(124, 156, 255, 0.2);
}

.name {
  padding: 2px 8px;
  border-radius: 999px;
  background: #2b3352;
  font-weight: 700;
}

.diag {
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(255, 209, 102, 0.16);
  color: #ffe0a3;
  cursor: help;
}

.error {
  color: #ff9fae;
  font-weight: 600;
}

.muted {
  opacity: 0.65;
}
</style>
