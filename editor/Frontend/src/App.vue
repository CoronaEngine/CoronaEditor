<script setup lang="ts">
import { onMounted, ref } from 'vue'
import AssetPanel from './components/AssetPanel.vue'
import CameraPanel from './components/CameraPanel.vue'
import MaterialPanel from './components/MaterialPanel.vue'
import PropertiesPanel from './components/PropertiesPanel.vue'
import { bridgeAvailable, corona, on, type ActorSummary, type SceneInfo } from './corona'

const scenes = ref<SceneInfo[]>([])
const actors = ref<ActorSummary[]>([])
const selectedScene = ref<number | null>(null)
const selectedActor = ref<number | null>(null)
const error = ref<string | null>(null)

function withErrors(action: () => void) {
  try {
    error.value = null
    action()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

function refreshScenes() {
  scenes.value = corona.listScenes()
  if (selectedScene.value === null && scenes.value.length > 0) {
    selectScene(scenes.value[0].id)
  }
}

function ensureCamera(scene: number) {
  if (corona.listCameras(scene).length > 0) return
  // 新建场景没有相机：给一个能看见原点的默认视角，否则引擎不渲染任何画面。
  const id = corona.createCamera(scene, {
    pose: { position: [2.5, 1.5, -3.5], forward: [-0.5, -0.25, 1], world_up: [0, 1, 0], fov: 60 },
    view: { open: true, width: 1280, height: 720 },
  })
  corona.setActiveCamera(scene, id)
}

function selectScene(id: number) {
  withErrors(() => {
    selectedScene.value = id
    selectedActor.value = null
    ensureCamera(id)
    actors.value = corona.listActors(id)
  })
}

function refreshActors() {
  if (selectedScene.value === null) return
  withErrors(() => {
    actors.value = corona.listActors(selectedScene.value as number)
  })
}

function createScene() {
  withErrors(() => {
    const id = corona.createScene('scene')
    refreshScenes()
    selectScene(id)
  })
}

function createActor() {
  if (selectedScene.value === null) return
  withErrors(() => {
    const id = corona.createActor(selectedScene.value as number, {
      name: 'actor',
      transform: { position: [0, 0, 0] },
    })
    refreshActors()
    selectedActor.value = id
  })
}

function selectActor(id: number) {
  selectedActor.value = id
}

onMounted(() => {
  if (!bridgeAvailable) return
  withErrors(refreshScenes)
  // 引擎推送的场景变更事件：actor 增删改后自动刷新列表。
  on('scene.changed', () => withErrors(refreshActors))
})
</script>

<template>
  <div v-if="!bridgeAvailable" class="banner">
    coronaNative 未注入：这需要在 CoronaEngine 宿主里运行（不是普通浏览器）。
  </div>
  <div v-else-if="error" class="banner">{{ error }}</div>

  <div class="layout">
    <section class="panel">
      <h2>Scenes</h2>
      <div class="toolbar">
        <button class="primary" @click="createScene">新建场景</button>
        <button @click="refreshScenes">刷新</button>
      </div>
      <div class="list">
        <div
          v-for="scene in scenes"
          :key="scene.id"
          class="row"
          :class="{ selected: scene.id === selectedScene }"
          @click="selectScene(scene.id)"
        >
          <span>{{ scene.name }}</span>
          <span class="tag">#{{ scene.id }}</span>
        </div>
        <p v-if="scenes.length === 0" class="muted">还没有场景</p>
      </div>
    </section>

    <section class="panel">
      <h2>Actors</h2>
      <div class="toolbar">
        <button :disabled="selectedScene === null" @click="createActor">新建 Actor</button>
        <button :disabled="selectedScene === null" @click="refreshActors">刷新</button>
      </div>
      <div class="list">
        <div
          v-for="actor in actors"
          :key="actor.id"
          class="row"
          :class="{ selected: actor.id === selectedActor }"
          @click="selectActor(actor.id)"
        >
          <span>{{ actor.name }}</span>
          <span class="tag">{{ actor.asset }}</span>
        </div>
        <p v-if="actors.length === 0" class="muted">场景里还没有 actor</p>
      </div>
    </section>

    <section class="workspace">
      <CameraPanel v-if="selectedScene !== null" :scene="selectedScene" @changed="refreshActors" />
      <MaterialPanel
        v-if="selectedScene !== null && selectedActor !== null"
        :scene="selectedScene"
        :actor="selectedActor"
        @changed="refreshActors"
      />
      <AssetPanel v-if="selectedScene !== null" :scene="selectedScene" @changed="refreshActors" />
      <PropertiesPanel
        v-if="selectedScene !== null && selectedActor !== null"
        :scene="selectedScene"
        :actor="selectedActor"
        @changed="refreshActors"
      />
      <p v-else class="muted">选中一个 actor 查看属性</p>
    </section>
  </div>
</template>
