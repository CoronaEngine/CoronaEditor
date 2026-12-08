<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { bridgeAvailable, pickPath, project, type RecentProject } from '../corona'

const emit = defineEmits<{ (event: 'opened', scene: number): void }>()

const RECENT_KEY = 'corona.recentProjects'
const baseDir = ref('CoronaProjects')
const projectName = ref('MyProject')
const recent = ref<RecentProject[]>([])
const busy = ref(false)
const error = ref<string | null>(null)

function describe(reason: unknown): string {
  if (reason && typeof reason === 'object' && 'message' in reason) {
    return String((reason as { message: unknown }).message)
  }
  return String(reason)
}

function readHistory(): RecentProject[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY)
    if (!raw) return []
    const value = JSON.parse(raw) as RecentProject[]
    return Array.isArray(value) ? value.filter((entry) => entry && entry.path) : []
  } catch {
    return []
  }
}

function remember(path: string, name?: string): void {
  const entry: RecentProject = {
    path,
    name: name || path.split(/[\\/]/).filter(Boolean).pop() || path,
    modified: Date.now(),
  }
  const next = [entry, ...readHistory().filter((item) => item.path !== path)].slice(0, 10)
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next))
  } catch {
    // file:// profiles may forbid storage; the backend scan still lists projects.
  }
  recent.value = next
}

async function loadRecent(): Promise<void> {
  const history = readHistory()
  let scanned: RecentProject[] = []
  try {
    const value = await project.recent(baseDir.value)
    if (Array.isArray(value)) scanned = value as RecentProject[]
  } catch {
    // first run: no base directory yet
  }
  const byPath = new Map<string, RecentProject>()
  for (const entry of [...scanned, ...history]) {
    if (entry?.path && !byPath.has(entry.path)) byPath.set(entry.path, entry)
  }
  recent.value = [...byPath.values()]
    .sort((a, b) => (b.modified ?? 0) - (a.modified ?? 0))
    .slice(0, 10)
}

onMounted(() => {
  void loadRecent()
})

async function run(action: () => Promise<unknown>): Promise<void> {
  if (busy.value) return
  busy.value = true
  error.value = null
  try {
    const result = (await action()) as {
      scene?: number
      name?: string
      project_path?: string
    }
    if (typeof result?.scene !== 'number') {
      throw new Error('项目已打开，但没有返回场景句柄')
    }
    if (result.project_path) remember(result.project_path, result.name)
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

async function browseAndOpen(): Promise<void> {
  if (busy.value || !bridgeAvailable) return
  error.value = null
  const chosen = await pickPath('打开项目文件夹', '', true)
  if (!chosen) return
  await run(() => project.open(chosen))
}

function openRecent(entry: RecentProject): void {
  void run(() => project.open(entry.path))
}
</script>

<template>
  <main class="start-page">
    <section class="start-card">
      <header class="brand">
        <span class="mark">C</span>
        <div class="brand-copy">
          <h1>Corona Engine</h1>
          <p class="muted">创建项目，或打开已有项目</p>
        </div>
      </header>

      <p v-if="!bridgeAvailable" class="banner">
        coronaNative 未注入：请从 CoronaEngine 宿主启动，而不是普通浏览器。
      </p>
      <p v-else-if="error" class="start-error">{{ error }}</p>

      <div class="columns">
        <div class="left-column">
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
            <button class="primary wide" :disabled="busy || !bridgeAvailable" @click="createAndEnter">
              {{ busy ? '创建中…' : '创建并进入' }}
            </button>
            <p class="hint">目录相对于引擎工作目录；会自动创建项目目录、默认场景和相机。</p>
          </section>

          <section class="start-section">
            <h2>打开项目</h2>
            <button class="primary wide" :disabled="busy || !bridgeAvailable" @click="browseAndOpen">
              {{ busy ? '打开中…' : '浏览项目文件夹…' }}
            </button>
            <p class="hint">弹出文件管理器，选择包含 scene.ini 的项目文件夹。</p>
          </section>
        </div>

        <section class="recent-panel">
          <h2>最近项目</h2>
          <div v-if="recent.length" class="recent-list">
            <button
              v-for="entry in recent"
              :key="entry.path"
              class="recent-row"
              :disabled="busy"
              @click="openRecent(entry)"
            >
              <span class="recent-name">{{ entry.name }}</span>
              <span class="recent-path">{{ entry.path }}</span>
            </button>
          </div>
          <p v-else class="recent-empty">还没有最近项目。</p>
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
  padding: 28px;
  background:
    radial-gradient(1100px 620px at 50% -12%, rgba(76, 141, 255, 0.22), transparent 62%),
    radial-gradient(800px 520px at 100% 100%, rgba(76, 141, 255, 0.07), transparent 60%),
    #0b0d11;
  color: var(--text, #d7dae0);
  z-index: 20;
}

.start-card {
  width: min(1120px, 94vw);
  max-height: calc(100vh - 56px);
  overflow: auto;
  padding: 40px 44px 36px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 20px;
  background: linear-gradient(180deg, rgba(29, 33, 40, 0.96), rgba(16, 19, 24, 0.98));
  box-shadow:
    0 30px 100px rgba(0, 0, 0, 0.55),
    inset 0 1px 0 rgba(255, 255, 255, 0.04);
}

.brand {
  display: flex;
  align-items: center;
  gap: 18px;
  margin-bottom: 32px;
  padding-bottom: 26px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
}

.mark {
  display: grid;
  place-items: center;
  width: 56px;
  height: 56px;
  border-radius: 15px;
  background: linear-gradient(160deg, #6aa2ff, #3f7df0);
  color: #fff;
  font-size: 28px;
  font-weight: 700;
  box-shadow: 0 10px 28px rgba(76, 141, 255, 0.35);
}

.brand-copy h1 {
  margin: 0;
  font-size: 28px;
  font-weight: 650;
  letter-spacing: 0.01em;
}

.brand-copy p {
  margin: 4px 0 0;
  font-size: 14px;
}

h2 {
  margin: 0 0 14px;
  font-size: 13px;
  font-weight: 600;
  color: var(--muted, #8b9098);
  text-transform: uppercase;
  letter-spacing: 0.1em;
}

h3 {
  margin: 24px 0 10px;
  font-size: 12px;
  font-weight: 600;
  color: var(--muted, #8b9098);
  text-transform: uppercase;
  letter-spacing: 0.1em;
}

.columns {
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr);
  gap: 40px;
  align-items: stretch;
}

.left-column {
  display: flex;
  flex-direction: column;
  gap: 28px;
  min-width: 0;
}

.start-section {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}

.recent-panel {
  display: flex;
  flex-direction: column;
  height: 430px;
  min-width: 0;
  padding: 16px;
  border: 1px solid rgba(255, 255, 255, 0.07);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.018);
}

.recent-panel h2 {
  margin-bottom: 12px;
}

label {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12.5px;
  color: var(--muted, #8b9098);
}

input[type='text'] {
  width: 100%;
  padding: 9px 12px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 8px;
  background: #15181d;
  color: var(--text, #d7dae0);
  font: inherit;
  font-size: 14px;
  outline: none;
}

input[type='text']:focus {
  border-color: rgba(76, 141, 255, 0.7);
  box-shadow: 0 0 0 3px rgba(76, 141, 255, 0.12);
}

button {
  align-self: flex-start;
  padding: 9px 16px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 8px;
  background: #262b33;
  color: var(--text, #d7dae0);
  font: inherit;
  font-size: 14px;
  cursor: pointer;
}

button:hover:not(:disabled) {
  background: #2f3540;
}

button.primary {
  border-color: transparent;
  background: linear-gradient(160deg, #5b95ff, #3f7df0);
  color: #fff;
  box-shadow: 0 8px 22px rgba(63, 125, 240, 0.28);
}

button.primary:hover:not(:disabled) {
  background: linear-gradient(160deg, #6aa2ff, #4a86f5);
}

button.wide {
  align-self: stretch;
  justify-content: center;
  padding: 11px 16px;
  font-weight: 600;
}

button:disabled {
  opacity: 0.45;
  cursor: default;
}

.recent-list {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  gap: 8px;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding-right: 4px;
  scrollbar-width: thin;
  scrollbar-color: #3b4350 transparent;
}

.recent-empty {
  display: grid;
  flex: 1;
  place-items: center;
  margin: 0;
  font-size: 12px;
  color: var(--muted, #8b9098);
}

.recent-list::-webkit-scrollbar {
  width: 8px;
}

.recent-list::-webkit-scrollbar-thumb {
  border: 2px solid transparent;
  border-radius: 8px;
  background: #3b4350;
  background-clip: padding-box;
}

.recent-list::-webkit-scrollbar-track {
  background: transparent;
}

.recent-row {
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  align-items: flex-start;
  gap: 4px;
  width: 100%;
  padding: 10px 12px;
  border: 1px solid rgba(255, 255, 255, 0.07);
  border-radius: 9px;
  background: rgba(255, 255, 255, 0.025);
  text-align: left;
}

.recent-row:hover:not(:disabled) {
  border-color: rgba(76, 141, 255, 0.35);
  background: rgba(76, 141, 255, 0.07);
}

.recent-name {
  font-size: 13px;
  font-weight: 550;
}

.recent-path {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  color: var(--muted, #8b9098);
}

.hint {
  margin: 0;
  font-size: 12px;
  line-height: 1.55;
  color: var(--muted, #8b9098);
}

.hint.empty {
  margin-top: 4px;
}

.start-error,
.banner {
  margin: 0 0 20px;
  padding: 10px 12px;
  border: 1px solid #6a3a3a;
  border-radius: 8px;
  background: #4a2b2b;
  color: #ffc9c9;
  font-size: 13px;
}

@media (max-width: 860px) {
  .start-card {
    padding: 28px;
  }

  .columns {
    grid-template-columns: 1fr;
    gap: 28px;
  }

  .recent-panel {
    height: 300px;
  }
}
</style>
