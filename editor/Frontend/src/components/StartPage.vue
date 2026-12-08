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
    radial-gradient(1100px 620px at 50% -12%, rgba(124, 156, 255, 0.28), transparent 62%),
    radial-gradient(800px 520px at 100% 100%, rgba(255, 209, 102, 0.08), transparent 60%),
    #141726;
  color: var(--text, #f2f4ff);
  z-index: 20;
}

.start-card {
  width: min(1120px, 94vw);
  max-height: calc(100vh - 56px);
  overflow: auto;
  padding: 40px 44px 36px;
  border: 2px solid #46517d;
  border-radius: 24px;
  background: linear-gradient(180deg, #2a3150, #222842);
  box-shadow:
    0 8px 0 rgba(9, 12, 24, 0.35),
    0 24px 70px rgba(0, 0, 0, 0.42);
}

.brand {
  display: flex;
  align-items: center;
  gap: 18px;
  margin-bottom: 32px;
  padding-bottom: 26px;
  border-bottom: 2px solid #2f3756;
}

.mark {
  display: grid;
  place-items: center;
  width: 58px;
  height: 58px;
  border-radius: 18px;
  background: linear-gradient(160deg, #ffe08a, #ffb45c);
  color: #2a1a08;
  font-size: 30px;
  font-weight: 800;
  box-shadow: 0 5px 0 #b06a2a;
}

.brand-copy h1 {
  margin: 0;
  font-size: 30px;
  font-weight: 800;
  letter-spacing: 0.01em;
}

.brand-copy p {
  margin: 4px 0 0;
  font-size: 14px;
  color: var(--muted, #a8b1d2);
}

h2 {
  margin: 0 0 14px;
  font-size: 11px;
  font-weight: 800;
  color: #c4cdf0;
  text-transform: uppercase;
  letter-spacing: 0.12em;
}

h3 {
  margin: 24px 0 10px;
  font-size: 11px;
  font-weight: 800;
  color: #c4cdf0;
  text-transform: uppercase;
  letter-spacing: 0.12em;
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
  border: 2px solid #3d476b;
  border-radius: 16px;
  background: #1b2033;
}

.recent-panel h2 {
  margin-bottom: 12px;
}

label {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  color: #bfc8ea;
}

input[type='text'] {
  width: 100%;
  padding: 9px 12px;
  border: 2px solid #3d476b;
  border-radius: 10px;
  background: #151a2b;
  color: var(--text, #f2f4ff);
  font: inherit;
  font-size: 14px;
  outline: none;
  box-shadow: inset 0 2px 0 rgba(0, 0, 0, 0.18);
}

input[type='text']:focus {
  border-color: var(--accent, #7c9cff);
  box-shadow: 0 0 0 3px rgba(124, 156, 255, 0.22);
}

button {
  align-self: flex-start;
  padding: 9px 16px;
  border: 2px solid #46517d;
  border-radius: 12px;
  background: #2c3453;
  color: var(--text, #f2f4ff);
  font: inherit;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
  box-shadow: 0 3px 0 rgba(9, 12, 24, 0.5);
  transition: transform 80ms ease, background 120ms ease, border-color 120ms ease;
}

button:hover:not(:disabled) {
  border-color: var(--accent, #7c9cff);
  background: #374066;
  transform: translateY(-1px);
}

button:active:not(:disabled) {
  transform: translateY(2px);
  box-shadow: none;
}

button.primary {
  border-color: #c0d0ff;
  background: linear-gradient(180deg, #a8c1ff, #7c9cff);
  color: #101426;
  box-shadow: 0 3px 0 #4059b8;
}

button.primary:hover:not(:disabled) {
  background: linear-gradient(180deg, #b7ccff, #8caaff);
}

button.wide {
  align-self: stretch;
  justify-content: center;
  padding: 11px 16px;
  font-weight: 800;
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
  scrollbar-color: #46517d transparent;
}

.recent-empty {
  display: grid;
  flex: 1;
  place-items: center;
  margin: 0;
  font-size: 12px;
  color: var(--muted, #a8b1d2);
}

.recent-list::-webkit-scrollbar {
  width: 8px;
}

.recent-list::-webkit-scrollbar-thumb {
  border: 2px solid transparent;
  border-radius: 8px;
  background: #46517d;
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
  border: 2px solid #3d476b;
  border-radius: 12px;
  background: #2b3352;
  text-align: left;
}

.recent-row:hover:not(:disabled) {
  border-color: var(--accent, #7c9cff);
  background: #34406b;
}

.recent-name {
  font-size: 13px;
  font-weight: 700;
}

.recent-path {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  color: var(--muted, #a8b1d2);
}

.hint {
  margin: 0;
  font-size: 12px;
  line-height: 1.55;
  color: var(--muted, #a8b1d2);
}

.hint.empty {
  margin-top: 4px;
}

.start-error,
.banner {
  margin: 0 0 20px;
  padding: 10px 12px;
  border: 2px solid #7a3d55;
  border-radius: 12px;
  background: #5b2f45;
  color: #ffe3ec;
  font-size: 13px;
  font-weight: 600;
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
