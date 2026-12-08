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
    <p v-if="error" class="banner">{{ error }}</p>

    <template v-if="kind === 'outliner'">
      <OutlinerPanel />
    </template>

    <template v-else-if="kind === 'camera'">
      <CameraPanel v-if="scene !== null" :key="`camera-${scene}`" :scene="scene" />
      <p v-else class="empty">还没有打开场景</p>
    </template>

    <template v-else-if="kind === 'audio'">
      <AudioPanel
        v-if="scene !== null"
        :key="`audio-${scene}-${actor}`"
        :scene="scene"
        :actor="actor"
      />
      <p v-else class="empty">还没有打开场景</p>
    </template>

    <template v-else-if="kind === 'assets'">
      <AssetPanel v-if="scene !== null" :key="`assets-${scene}`" :scene="scene" />
      <p v-else class="empty">还没有打开场景</p>
    </template>

    <template v-else-if="kind === 'actor'">
      <template v-if="scene !== null && actor !== null">
        <PropertiesPanel
          :key="`actor-${scene}-${actor}`"
          :scene="scene"
          :actor="actor"
        />
        <MaterialPanel
          :key="`material-${scene}-${actor}`"
          :scene="scene"
          :actor="actor"
        />
      </template>
      <p v-else-if="scene === null" class="empty">还没有打开场景</p>
      <p v-else class="empty">在场景树里选中一个 Actor</p>
    </template>

    <p v-else class="empty">未知面板：{{ kind }}</p>
  </main>
</template>

