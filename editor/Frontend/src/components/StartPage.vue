<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { bridgeAvailable, project } from '../corona'

const emit = defineEmits<{ (event: 'opened', scene: number): void }>()

const LAST_PROJECT_KEY = 'corona.lastProject'
const baseDir = ref('CoronaProjects')
const projectName = ref('MyProject')
const openPath = ref('')
const recentPath = ref('')
const recentName = ref('')
const busy = ref(false)
const error = ref<string | null>(null)

function describe(reason: unknown): string {
  if (reason && typeof reason === 'object' && 'message' in reason) {
    return String((reason as { message: unknown }).message)
  }
  return String(reason)
}

function remember(path: string): void {
  try {
    localStorage.setItem(LAST_PROJECT_KEY, path)
  } catch {
    // file:// profiles may forbid storage; the recent-project scan still works.
  }
}

async function loadRecent(): Promise<void> {
  try {
    const saved = localStorage.getItem(LAST_PROJECT_KEY)
    if (saved) openPath.value = saved
  } catch {
    // no storage in this profile
  }
  try {
    const recent = (await project.recent(baseDir.value)) as {
      path?: string
      name?: string
    } | null
    if (recent?.path) {
      recentPath.value = recent.path
      recentName.value = recent.name ?? recent.path
      if (!openPath.value) openPath.value = recent.path
    }
  } catch {
    // first run: no base directory yet
  }
}

onMounted(() => {
  void loadRecent()
})

async function run(action: () => Promise<unknown>): Promise<void> {
  if (busy.value) return
  busy.value = true
  error.value = null
  try {
    const result = (await action()) as { scene?: number; project_path?: string }
    if (typeof result?.scene !== 'number') {
      throw new Error('项目已创建，但没有返回场景句柄')
    }
    if (result.project_path) remember(result.project_path)
    emit('opened', result.scene)
  } catch (reason) {
    error.value = describe(reason)
  } finally {
    busy.value = false
  }
}

function createAndEnter(): void {
  const base = baseDir.value.trim()
  const name = projectName.value.trim()
  if (!base || !name) {
    error.value = '请填写项目目录和项目名'
    return
  }
  void run(() => project.create({ base_dir: base, dir_stem: name }))
}

function openExisting(): void {
  const path = openPath.value.trim() || recentPath.value
  if (!path) {
    error.value = '没有可复用的项目，请填写项目目录'
    return
  }
  openPath.value = path
  void run(() => project.open(path))
}
</script>

<template>
  <main class="start-page">
    <section class="start-card">
      <div class="brand">
        <span class="mark">C</span>
        <div>
          <h1>Corona Engine</h1>
          <p class="muted">创建项目，或打开已有项目</p>
        </div>
      </div>

      <p v-if="!bridgeAvailable" class="banner">
        coronaNative 未注入：请从 CoronaEngine 宿主启动，而不是普通浏览器。
      </p>
      <p v-else-if="error" class="start-error">{{ error }}</p>

      <div class="columns">
        <section class="start-section">
          <h2>新建项目</h2>
          <label>
            项目目录
            <input v-model="baseDir" type="text" spellcheck="false" placeholder="CoronaProjects" />
          </label>
          <label>
            项目名
            <input v-model="projectName" type="text" spellcheck="false" placeholder="MyProject" />
          </label>
          <button class="primary" :disabled="busy || !bridgeAvailable" @click="createAndEnter">
            {{ busy ? '创建中…' : '创建并进入' }}
          </button>
          <p class="hint">目录相对于引擎工作目录；会自动创建项目目录、默认场景和相机。</p>
        </section>

        <section class="start-section">
          <h2>打开项目</h2>
          <label>
            项目目录
            <input
              v-model="openPath"
              type="text"
              spellcheck="false"
              placeholder="例如 D:/Projects/MyProject"
              @keydown.enter="openExisting"
            />
          </label>
          <button :disabled="busy || !bridgeAvailable" @click="openExisting">
            {{ busy ? '打开中…' : '打开并进入' }}
          </button>
          <p v-if="recentName" class="hint">上次项目：{{ recentName }}</p>
          <p class="hint">打开包含 scene.ini 的项目目录。</p>
        </section>
      </div>
    </section>
  </main>
</template>

<style scoped>
.start-page {
  position: fixed;
  inset: 0;
  display: grid;
  place-items: center;
  background: radial-gradient(circle at 50% 20%, #243149 0%, #14171c 55%, #0d0f12 100%);
  color: var(--text, #d7dae0);
  z-index: 20;
}

.start-card {
  width: min(760px, calc(100vw - 64px));
  padding: 32px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 14px;
  background: rgba(20, 23, 28, 0.92);
  box-shadow: 0 24px 80px rgba(0, 0, 0, 0.45);
}

.brand {
  display: flex;
  align-items: center;
  gap: 14px;
  margin-bottom: 24px;
}

.mark {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 10px;
  background: var(--accent, #4c8dff);
  color: #fff;
  font-size: 22px;
  font-weight: 700;
}

h1 {
  margin: 0;
  font-size: 20px;
  letter-spacing: 0.02em;
}

h2 {
  margin: 0 0 12px;
  font-size: 13px;
  color: var(--muted, #8b9098);
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

.columns {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 24px;
}

.start-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

label {
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: 12px;
  color: var(--muted, #8b9098);
}

input[type='text'] {
  background: #1b1d21;
  color: var(--text, #d7dae0);
  border: 1px solid var(--border, #33373d);
  border-radius: 6px;
  padding: 7px 9px;
  font: inherit;
}

button {
  align-self: flex-start;
  padding: 7px 14px;
  border: 1px solid var(--border, #33373d);
  border-radius: 6px;
  background: #2c3138;
  color: var(--text, #d7dae0);
  cursor: pointer;
}

button.primary {
  border-color: transparent;
  background: var(--accent, #4c8dff);
  color: #fff;
}

button:disabled {
  opacity: 0.45;
  cursor: default;
}

.hint {
  margin: 0;
  font-size: 11px;
  line-height: 1.5;
  color: var(--muted, #8b9098);
}

.start-error {
  margin: 0 0 16px;
  padding: 8px 10px;
  border: 1px solid #6a3a3a;
  border-radius: 6px;
  background: #4a2b2b;
  color: #ffc9c9;
}

.banner {
  margin: 0 0 16px;
  padding: 8px 10px;
  border: 1px solid #6a3a3a;
  border-radius: 6px;
  background: #4a2b2b;
  color: #ffc9c9;
}
</style>
