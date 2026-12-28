<script setup lang="ts">
import { reflection } from '../reflection'
import { rpcReady } from '../editorRpc'
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { bridgeAvailable, pickPath, project, type RecentProject } from '../corona'
import { describeError } from '../ui/errors'
import { resumeTarget, type ResumeTarget } from '../ui/resume'

const emit = defineEmits<{
  (event: 'opened', scene: number, isProject?: boolean): void
}>()

const RECENT_KEY = 'corona.recentProjects'
const baseDir = ref('CoronaProjects')
const projectName = ref('MyProject')
const recent = ref<RecentProject[]>([])
const busy = ref(true)
/** Which action is in flight; only that button shows its own progress label. */
const pending = ref<'create' | 'open' | 'import' | null>(null)
const error = ref<string | null>(null)
const resume = ref<ResumeTarget | null>(null)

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

// The native bridge can be ready before the optional archive service.
let startupTimer = 0
onMounted(() => {
  const deadline = Date.now() + 15000
  function connectArchive() {
    if (rpcReady()) {
      void loadRecent()
      void detectOpenProject()
    } else {
      busy.value = false
      if (Date.now() < deadline) startupTimer = window.setTimeout(connectArchive, 500)
    }
  }
  connectArchive()
})
onBeforeUnmount(() => window.clearTimeout(startupTimer))

/**
 * 页面刷新后引擎里的项目还开着：启动页要给一个回到编辑态的入口，
 * 否则再点「打开」只会拿到「A project is already open」。
 */
async function detectOpenProject(): Promise<void> {
  try {
    const current = await project.current(true)
    if (current && typeof current === 'object' && 'startupPath' in current && typeof current.startupPath === 'string') {
      const path = current.startupPath
      busy.value = false
      await run(() => project.open(path), 'open')
      return
    }
    resume.value = resumeTarget(current)
  } catch {
    // 没有打开的项目，或旧运行时没有 project.current。
  } finally {
    if (!pending.value) busy.value = false
  }
}

function resumeProject(): void {
  if (resume.value === null) return
  emit('opened', resume.value.scene)
}

async function run(
  action: () => Promise<unknown>,
  kind: 'create' | 'open' | 'import',
): Promise<void> {
  if (busy.value || resume.value) return
  busy.value = true
  pending.value = kind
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
    // 外部场景导入只建场景、不建项目：编辑器不能给它开项目保存/自动保存，最近项目也不该记它。
    const projectPath = result.project_path ?? ''
    if (projectPath) remember(projectPath, result.name)
    emit('opened', result.scene, projectPath.length > 0)
  } catch (reason) {
    error.value = describeError(reason)
  } finally {
    busy.value = false
    pending.value = null
  }
}

function openTemporary() {
  void run(async () => {
    const api = await reflection.bind()
    const { id } = await api.functions['engine.create_scene']<{ id: number }>({ args: ['Temporary'], fields: ['id'] })
    return { scene: id }
  }, 'create')
}

function createAndEnter(): void {
  const base = baseDir.value.trim()
  const name = projectName.value.trim()
  if (!base || !name) {
    error.value = '请填写项目目录和项目名'
    return
  }
  void run(() => project.create({ base_dir: base, dir_stem: name }), 'create')
}

async function browseAndOpen(): Promise<void> {
  if (busy.value || !bridgeAvailable) return
  error.value = null
  const chosen = await pickPath('打开项目文件夹', '', true)
  if (!chosen) return
  await run(() => project.open(chosen), 'open')
}

/**
 * External projects are files, not `project.json` folders: Mitsuba scenes, PBRT scenes and
 * scene snapshots are parsed by `project.import` into a temporary scene. Without this entry
 * the start page could only reach them after creating an unrelated project first.
 */
async function browseAndImport(): Promise<void> {
  if (busy.value || !bridgeAvailable) return
  error.value = null
  const chosen = await pickPath('导入外部场景', '*.xml,*.pbrt,*.snapshot.json')
  if (!chosen) return
  await run(() => project.importScene(chosen), 'import')
}

function openRecent(entry: RecentProject): void {
  void run(() => project.open(entry.path), 'open')
}
</script>

<template>
  <main class="start">
    <section class="start__card">
      <header class="start__brand">
        <span class="start__mark">C</span>
        <div class="start__brand-copy">
          <h1>Corona Engine</h1>
          <p class="hint">创建项目，或打开已有项目</p>
        </div>
      </header>

      <p v-if="!bridgeAvailable" class="banner">
        coronaNative 未注入：请从 CoronaEngine 宿主启动，而不是普通浏览器。
      </p>
      <p v-else-if="error" class="banner">{{ error }}</p>

      <button v-if="bridgeAvailable" class="btn" data-action="native-scene" :disabled="busy || !!resume"
        @click="openTemporary">新建临时场景（不保存）</button>
      <div class="start__columns">
        <div class="start__column">
          <section v-if="resume" class="start__section">
            <h2>继续当前项目</h2>
            <button
              class="btn btn--primary start__submit"
              data-action="start-resume"
              @click="resumeProject"
            >继续 {{ resume.name }}</button>
            <p class="hint">引擎里已经打开了这个项目（例如刚刷新过页面）。</p>
          </section>

          <section class="start__section">
            <h2>新建项目</h2>
            <label class="start__field">
              <span>项目目录</span>
              <input
                class="input"
                v-model="baseDir"
                type="text"
                spellcheck="false"
                placeholder="CoronaProjects"
              />
            </label>
            <label class="start__field">
              <span>项目名</span>
              <input
                class="input"
                v-model="projectName"
                type="text"
                spellcheck="false"
                placeholder="MyProject"
              />
            </label>
            <button
              class="btn btn--primary start__submit"
              data-action="start-create"
              :disabled="busy || !!resume || !bridgeAvailable"
              @click="createAndEnter"
            >
              {{ pending === 'create' ? '创建中…' : '创建并进入' }}
            </button>
            <p class="hint">目录相对于引擎工作目录；会自动创建项目目录、默认场景和相机。</p>
          </section>

          <section class="start__section">
            <h2>打开项目</h2>
            <button
              class="btn start__submit"
              data-action="start-open"
              :disabled="busy || !!resume || !bridgeAvailable"
              @click="browseAndOpen"
            >
              {{ pending === 'open' ? '打开中…' : '浏览项目文件夹…' }}
            </button>
            <p class="hint">包含 project.json 的项目文件夹；外部场景在下方导入。</p>
          </section>

          <section class="start__section">
            <h2>导入外部项目</h2>
            <button
              class="btn start__submit"
              data-action="start-import"
              :disabled="busy || !!resume || !bridgeAvailable"
              @click="browseAndImport"
            >
              {{ pending === 'import' ? '导入中…' : '选择场景文件…' }}
            </button>
            <p class="hint">
              Mitsuba（.xml）、PBRT（.pbrt）与快照（.snapshot.json）；临时场景，不写回磁盘。
            </p>
          </section>
        </div>

        <section class="start__recent">
          <h2>最近项目</h2>
          <div v-if="recent.length" class="start__recent-list">
            <button
              v-for="entry in recent"
              :key="entry.path"
              class="start__recent-row"
              :disabled="busy || !!resume"
              @click="openRecent(entry)"
            >
              <span class="start__recent-name">{{ entry.name }}</span>
              <span class="start__recent-path">{{ entry.path }}</span>
            </button>
          </div>
          <p v-else class="empty">还没有最近项目。</p>
        </section>
      </div>
    </section>
  </main>
</template>


