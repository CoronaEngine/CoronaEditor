<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import AssetPanel from './AssetPanel.vue'
import AudioPanel from './AudioPanel.vue'
import CameraPanel from './CameraPanel.vue'
import MaterialPanel from './MaterialPanel.vue'
import OutlinerPanel from './OutlinerPanel.vue'
import PropertiesPanel from './PropertiesPanel.vue'
import { readSelection, subscribeSelection, type Selection } from '../selection'

const kind = computed(() => {
  const match = window.location.hash.match(/^#\/Panel\/([a-z]+)/)
  return match?.[1] ?? ''
})

const scene = ref<number | null>(null)
const actor = ref<number | null>(null)
const error = ref<string | null>(null)
let unsubscribe: (() => void) | null = null

function apply(selection: Selection): void {
  scene.value = selection.scene
  actor.value = selection.actor
}

onMounted(() => {
  apply(readSelection())
  unsubscribe = subscribeSelection(apply)
})

onBeforeUnmount(() => {
  unsubscribe?.()
})
</script>

<template>
  <main class="panel-page">
    <p v-if="error" class="panel-error">{{ error }}</p>

    <template v-if="kind === 'outliner'">
      <OutlinerPanel />
    </template>

    <template v-else-if="kind === 'camera'">
      <CameraPanel v-if="scene !== null" :key="`camera-${scene}`" :scene="scene" />
      <p v-else class="panel-empty">还没有打开场景</p>
    </template>

    <template v-else-if="kind === 'audio'">
      <AudioPanel
        v-if="scene !== null"
        :key="`audio-${scene}-${actor}`"
        :scene="scene"
        :actor="actor"
      />
      <p v-else class="panel-empty">还没有打开场景</p>
    </template>

    <template v-else-if="kind === 'assets'">
      <AssetPanel v-if="scene !== null" :key="`assets-${scene}`" :scene="scene" />
      <p v-else class="panel-empty">还没有打开场景</p>
    </template>

    <template v-else-if="kind === 'actor'">
      <PropertiesPanel
        v-if="scene !== null && actor !== null"
        :key="`actor-${scene}-${actor}`"
        :scene="scene"
        :actor="actor"
      />
      <p v-else-if="scene === null" class="panel-empty">还没有打开场景</p>
      <p v-else class="panel-empty">在大纲里选中一个 actor</p>
    </template>

    <template v-else-if="kind === 'material'">
      <MaterialPanel
        v-if="scene !== null && actor !== null"
        :key="`material-${scene}-${actor}`"
        :scene="scene"
        :actor="actor"
      />
      <p v-else-if="scene === null" class="panel-empty">还没有打开场景</p>
      <p v-else class="panel-empty">在大纲里选中一个 actor</p>
    </template>

    <p v-else class="panel-empty">未知面板：{{ kind }}</p>
  </main>
</template>

<style scoped>
.panel-page {
  min-height: 100vh;
  padding: 14px;
  overflow: auto;
  background: #1b2033;
  color: var(--text, #f2f4ff);
  font-family: var(--font-ui, 'Segoe UI Rounded', system-ui, sans-serif);
}

.panel-page :deep(h2) {
  margin: 0 0 14px;
  color: #fff;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0;
  text-transform: none;
}

.panel-page :deep(h3) {
  margin: 16px 0 8px;
  color: #c4cdf0;
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

.panel-empty {
  display: grid;
  min-height: 60vh;
  place-items: center;
  margin: 0;
  color: var(--muted, #a8b1d2);
  font-weight: 600;
}

.panel-error {
  margin: 0 0 12px;
  padding: 8px 10px;
  border: 2px solid #7a3d55;
  border-radius: 12px;
  background: #5b2f45;
  color: #ffe3ec;
  font-weight: 600;
}
</style>
