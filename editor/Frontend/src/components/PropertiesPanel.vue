<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { corona, type ActorInfo, type Vec3Json } from '../corona'

const props = defineProps<{ scene: number; actor: number }>()
const emit = defineEmits<{ (e: 'changed'): void }>()

const info = ref<ActorInfo | null>(null)
const error = ref<string | null>(null)
const position = reactive({ x: 0, y: 0, z: 0 })
const scale = reactive({ x: 1, y: 1, z: 1 })

function copy(value: Vec3Json | undefined, fallback: number) {
  return { x: value?.[0] ?? fallback, y: value?.[1] ?? fallback, z: value?.[2] ?? fallback }
}

function load() {
  try {
    error.value = null
    const actor = corona.actorInfo(props.scene, props.actor)
    info.value = actor
    Object.assign(position, copy(actor.transform.position, 0))
    Object.assign(scale, copy(actor.transform.scale, 1))
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

function applyTransform() {
  try {
    error.value = null
    corona.setTransform(props.scene, props.actor, {
      position: [position.x, position.y, position.z],
      scale: [scale.x, scale.y, scale.z],
    })
    emit('changed')
    load()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

function toggleVisible() {
  try {
    error.value = null
    corona.setVisible(props.scene, props.actor, !info.value?.visible)
    emit('changed')
    load()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

function rename(name: string) {
  try {
    error.value = null
    corona.setActorName(props.scene, props.actor, name)
    emit('changed')
    load()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

onMounted(load)
</script>

<template>
  <div>
    <h2>Actor #{{ actor }}</h2>

    <p v-if="error" class="banner">{{ error }}</p>

    <template v-if="info">
      <div class="field">
        <label>名称</label>
        <input type="text" :value="info.name" @change="rename(($event.target as HTMLInputElement).value)" />
      </div>

      <div class="field">
        <label>位置</label>
        <input v-model.number="position.x" type="number" step="0.1" />
        <input v-model.number="position.y" type="number" step="0.1" />
        <input v-model.number="position.z" type="number" step="0.1" />
      </div>

      <div class="field">
        <label>缩放</label>
        <input v-model.number="scale.x" type="number" step="0.1" />
        <input v-model.number="scale.y" type="number" step="0.1" />
        <input v-model.number="scale.z" type="number" step="0.1" />
      </div>

      <div class="field">
        <label>可见</label>
        <button @click="toggleVisible">{{ info.visible ? '隐藏' : '显示' }}</button>
      </div>

      <div class="field">
        <label>资产</label>
        <span class="muted">{{ info.asset }}</span>
      </div>

      <div class="toolbar">
        <button class="primary" @click="applyTransform">应用变换</button>
        <button @click="load">重新读取</button>
      </div>
    </template>
  </div>
</template>
