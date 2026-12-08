<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { corona, importModelAndCreateActor, on, pickPath, type ActorSummary, type SceneInfo } from '../corona'
import { publishSelection, readSelection, subscribeSelection, type Selection } from '../selection'

const scenes = ref<SceneInfo[]>([])
const actors = ref<ActorSummary[]>([])
const selectedScene = ref<number | null>(null)
const selectedActor = ref<number | null>(null)
const busy = ref(false)
const status = ref<string | null>(null)
const error = ref<string | null>(null)

const ASSET_LABELS: Record<string, string> = {
  queued: '排队中',
  loading: '加载中',
  ready: '已就绪',
  failed: '加载失败',
}

function assetLabel(value: string): string {
  return ASSET_LABELS[value] ?? value
}
let syncing = false
let unsubscribeSelection: (() => void) | null = null
let unsubscribeScene: (() => void) | null = null

function guard(action: () => void): void {
  try {
    error.value = null
    action()
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : String(reason)
  }
}

function loadScenes(): void {
  guard(() => {
    scenes.value = corona.listScenes()
    if (selectedScene.value !== null &&
        !scenes.value.some((scene) => scene.id === selectedScene.value)) {
      selectedScene.value = null
      selectedActor.value = null
      actors.value = []
    }
  })
}

function loadActors(): void {
  guard(() => {
    actors.value = selectedScene.value === null ? [] : corona.listActors(selectedScene.value)
  })
}

function apply(selection: Selection): void {
  syncing = true
  selectedScene.value = selection.scene
  selectedActor.value = selection.actor
  loadActors()
  syncing = false
}

function chooseScene(id: number): void {
  if (syncing) return
  selectedScene.value = id
  selectedActor.value = null
  loadActors()
  publishSelection({ scene: id, actor: null })
}

function chooseActor(id: number): void {
  if (syncing) return
  selectedActor.value = id
  publishSelection({ scene: selectedScene.value, actor: id })
}

function createScene(): void {
  guard(() => {
    const id = corona.createScene('scene')
    loadScenes()
    chooseScene(id)
  })
}

async function importActorFile(): Promise<void> {
  if (selectedScene.value === null || busy.value) return
  const chosen = await pickPath('选择模型并创建 Actor', '*.fbx,*.glb,*.gltf,*.obj', false)
  if (!chosen) return
  busy.value = true
  error.value = null
  status.value = '导入中…'
  try {
    const id = await importModelAndCreateActor(selectedScene.value, chosen)
    loadActors()
    chooseActor(id)
    status.value = '完成'
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : String(reason)
    status.value = null
  } finally {
    busy.value = false
  }
}

function refresh(): void {
  loadScenes()
  if (selectedScene.value !== null) loadActors()
}

onMounted(() => {
  apply(readSelection())
  loadScenes()
  if (selectedScene.value !== null) loadActors()
  unsubscribeSelection = subscribeSelection(apply)
  unsubscribeScene = on('scene.changed', refresh)
})

onBeforeUnmount(() => {
  unsubscribeSelection?.()
  unsubscribeScene?.()
})
</script>

<template>
  <main class="panel-page outliner-page">
    <p v-if="error" class="panel-error">{{ error }}</p>

    <div class="outliner-block">
      <div class="outliner-head">
        <span>场景</span>
        <span class="outliner-actions">
          <button class="tiny" title="新建场景" @click="createScene">＋</button>
          <button class="tiny" title="刷新" @click="refresh">↻</button>
        </span>
      </div>
      <div class="outliner-list">
        <div
          v-for="scene in scenes"
          :key="scene.id"
          class="row"
          :class="{ selected: scene.id === selectedScene }"
          @click="chooseScene(scene.id)"
        >
          <span>{{ scene.name }}</span>
          <span class="tag">#{{ scene.id }}</span>
        </div>
        <p v-if="scenes.length === 0" class="muted">还没有场景</p>
      </div>
    </div>

    <div class="outliner-block">
      <div class="outliner-head">
        <span>Actor</span>
        <span class="outliner-actions">
          <button
            class="tiny"
            title="选择模型并创建 Actor"
            :disabled="selectedScene === null || busy"
            @click="importActorFile"
          >
            ＋
          </button>
          <button class="tiny" title="刷新" :disabled="selectedScene === null" @click="loadActors">
            ↻
          </button>
        </span>
      </div>
      <p v-if="status || busy" class="muted outliner-status">{{ busy ? '导入中…' : status }}</p>
      <div class="outliner-list">
        <div
          v-for="actor in actors"
          :key="actor.id"
          class="row"
          :class="{ selected: actor.id === selectedActor }"
          @click="chooseActor(actor.id)"
          @dblclick="chooseActor(actor.id)"
        >
          <span>{{ actor.name }}</span>
          <span class="tag">{{ assetLabel(actor.asset) }}</span>
        </div>
        <p v-if="actors.length === 0" class="muted">场景里还没有 Actor</p>
      </div>
    </div>
  </main>
</template>

<style scoped>
.outliner-page {
  min-height: 100vh;
  padding: 10px;
  overflow: auto;
  background: #1b2033;
  color: var(--text, #f2f4ff);
  font-family: var(--font-ui, 'Segoe UI Rounded', system-ui, sans-serif);
}

.outliner-page .outliner-block + .outliner-block {
  margin-top: 12px;
}

.outliner-status {
  margin: 0 4px 6px;
  font-size: 11px;
}

.panel-error {
  margin: 0 0 10px;
  padding: 8px 10px;
  border: 2px solid #7a3d55;
  border-radius: 12px;
  background: #5b2f45;
  color: #ffe3ec;
  font-weight: 600;
}
</style>
