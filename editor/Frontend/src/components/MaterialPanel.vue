<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { corona, type MaterialState } from '../corona'

const props = defineProps<{ scene: number; actor: number }>()
const emit = defineEmits<{ (e: 'changed'): void }>()

interface EditableMaterial {
  name: string
  base_color: [number, number, number, number]
  metallic: number
  roughness: number
}

const materials = ref<EditableMaterial[]>([])
const error = ref<string | null>(null)

function guard(action: () => void) {
  try {
    error.value = null
    action()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

function load() {
  guard(() => {
    const info = corona.actorInfo(props.scene, props.actor)
    const list = (info.materials ?? []) as MaterialState[]
    materials.value = list.map((m) => ({
      name: (m.name as string) ?? '*',
      base_color: (m.base_color as [number, number, number, number]) ?? [1, 1, 1, 1],
      metallic: (m.metallic as number) ?? 0,
      roughness: (m.roughness as number) ?? 0.5,
    }))
  })
}

function apply() {
  guard(() => {
    corona.setMaterials(
      props.scene,
      props.actor,
      materials.value.map((m) => ({
        name: m.name,
        base_color: m.base_color,
        metallic: m.metallic,
        roughness: m.roughness,
      })),
    )
    emit('changed')
    load()
  })
}

onMounted(load)
</script>

<template>
  <div style="margin-top: 16px">
    <h2>材质 / Material</h2>
    <p v-if="error" class="banner">{{ error }}</p>
    <p v-if="materials.length === 0" class="muted">
      该 Actor 没有可覆盖的材质，使用模型自带材质。
    </p>

    <div v-for="(m, index) in materials" :key="index" style="margin-bottom: 16px">
      <h3>{{ m.name === '*' ? '默认材质' : m.name }}</h3>

      <div class="field">
        <label>基础颜色（Base Color）</label>
        <input v-model.number="m.base_color[0]" type="number" step="0.05" @change="apply" />
        <input v-model.number="m.base_color[1]" type="number" step="0.05" @change="apply" />
        <input v-model.number="m.base_color[2]" type="number" step="0.05" @change="apply" />
      </div>

      <div class="field">
        <label>粗糙度（Roughness）</label>
        <input
          v-model.number="m.roughness"
          type="number"
          step="0.05"
          style="grid-column: span 3"
          @change="apply"
        />
      </div>

      <div class="field">
        <label>金属度（Metallic）</label>
        <input
          v-model.number="m.metallic"
          type="number"
          step="0.05"
          style="grid-column: span 3"
          @change="apply"
        />
      </div>
    </div>

    <div class="toolbar">
      <button @click="load">重新读取</button>
    </div>
  </div>
</template>
