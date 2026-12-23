<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { corona, importModelAndCreateActor, on, pickPath, type ActorSummary, type SceneInfo } from '../corona'
import { publishSelection, readSelection, subscribeSelection, type Selection } from '../selection'
import { assetStateLabel } from '../ui/labels'
import { createDebouncedRefresh } from '../ui/invalidation'
import { useActorStatusPolling } from '../ui/useActorStatusPolling'
import { pruneSelection } from '../ui/lists'

const scenes = ref<SceneInfo[]>([])
const actors = ref<ActorSummary[]>([])
const selectedScene = ref<number | null>(null)
const selectedActor = ref<number | null>(null)
const busy = ref(false)
const status = ref<string | null>(null)
const error = ref<string | null>(null)

let syncing = false
let unsubscribeSelection: (() => void) | null = null
let unsubscribeScene: (() => void) | null = null

async function guard(action: () => Promise<void>) {
  try {
    error.value = null
    await action()
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : String(reason)
  }
}

let sceneRevision = 0
let actorRevision = 0
function loadScenes() {
  const revision = ++sceneRevision
  return guard(async () => {
    const rows = await corona.listScenes()
    if (revision !== sceneRevision) return
    scenes.value = rows
    if (selectedScene.value !== null &&
        !scenes.value.some((scene) => scene.id === selectedScene.value)) {
      selectedScene.value = null
      selectedActor.value = null
      actors.value = []
    }
  })
}

function loadActors() {
  const revision = ++actorRevision
  const scene = selectedScene.value
  return guard(async () => {
    const rows = scene === null ? [] : await corona.listActors(scene)
    if (revision !== actorRevision || scene !== selectedScene.value) return
    actors.value = rows
    // 引擎侧可能删掉了当前选中的 Actor：清掉死 id，并同步给其它窗口。
    const pruned = pruneSelection(actors.value, selectedActor.value)
    if (pruned !== selectedActor.value) {
      selectedActor.value = pruned
      publishSelection({ scene: selectedScene.value, actor: pruned })
    }
  })
}

// Geometry readiness does not emit scene.changed; poll while any actor is still loading.
useActorStatusPolling(selectedScene, actors, loadActors)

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
  guard(async () => {
    const id = await corona.createScene('scene')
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
    const scene = selectedScene.value
    if (scene === null) return
    const id = await importModelAndCreateActor(scene, chosen)
    if (scene !== selectedScene.value) return
    await loadActors()
    if (scene !== selectedScene.value) return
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

const scheduledSceneRefresh = createDebouncedRefresh(refresh)

onMounted(() => {
  apply(readSelection())
  loadScenes()
  if (selectedScene.value !== null) loadActors()
  unsubscribeSelection = subscribeSelection(apply)
  unsubscribeScene = on('scene.changed', () => scheduledSceneRefresh.schedule())
})

onBeforeUnmount(() => {
  scheduledSceneRefresh.cancel()
  unsubscribeSelection?.()
  unsubscribeScene?.()
})
</script>

<template>
  <main class="panel-page">
    <p v-if="error" class="banner">{{ error }}</p>

    <section class="dock__group">
      <div class="dock__group-head">
        <span>场景</span>
        <span class="dock__actions">
          <button class="icon-btn" title="新建场景" @click="createScene">＋</button>
          <button class="icon-btn" title="刷新" @click="refresh">↻</button>
        </span>
      </div>
      <div class="dock__list">
        <div
          v-for="scene in scenes"
          :key="scene.id"
          class="row"
          :class="{ 'row--selected': scene.id === selectedScene }"
          @click="chooseScene(scene.id)"
        >
          <span class="row__name">{{ scene.name }}</span>
          <span class="row__meta">#{{ scene.id }}</span>
        </div>
        <p v-if="scenes.length === 0" class="empty">还没有场景</p>
      </div>
    </section>

    <section class="dock__group">
      <div class="dock__group-head">
        <span>Actor</span>
        <span class="dock__actions">
          <button
            class="icon-btn icon-btn--text"
            title="选择模型并创建 Actor"
            :disabled="selectedScene === null || busy"
            @click="importActorFile"
          >导入</button>
          <button
            class="icon-btn"
            title="刷新"
            :disabled="selectedScene === null"
            @click="loadActors"
          >↻</button>
        </span>
      </div>
      <p v-if="status || busy" class="hint dock__hint">{{ busy ? '导入中…' : status }}</p>
      <div class="dock__list">
        <div
          v-for="actor in actors"
          :key="actor.id"
          class="row"
          :class="{ 'row--selected': actor.id === selectedActor }"
          @click="chooseActor(actor.id)"
          @dblclick="chooseActor(actor.id)"
        >
          <span class="row__name">{{ actor.name }}</span>
          <span class="row__meta">{{ assetStateLabel(actor.asset) }}</span>
        </div>
        <p v-if="actors.length === 0" class="empty">场景里还没有 Actor</p>
      </div>
    </section>
  </main>
</template>

