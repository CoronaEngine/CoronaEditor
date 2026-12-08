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
    <h2>材质</h2>
    <p class="hint">材质决定模型表面的颜色和光泽，不会改变模型形状。</p>
    <p v-if="error" class="banner">{{ error }}</p>
    <p v-if="materials.length === 0" class="muted">
      这个对象没有可以单独修改的材质，正在使用模型自带材质。
    </p>

    <div v-for="(m, index) in materials" :key="index" style="margin-bottom: 16px">
      <h3>{{ m.name === '*' ? '默认材质' : m.name }}</h3>

      <div class="field">
        <label>基础颜色</label>
        <input v-model.number="m.base_color[0]" type="number" step="0.05" title="红色（0–1）" />
        <input v-model.number="m.base_color[1]" type="number" step="0.05" title="绿色（0–1）" />
        <input v-model.number="m.base_color[2]" type="number" step="0.05" title="蓝色（0–1）" />
      </div>
      <p class="hint">红、绿、蓝三个颜色通道，范围是 0–1；三个都是 1 就是白色。</p>

      <div class="field">
        <label>粗糙度（0–1）</label>
        <input
          v-model.number="m.roughness"
          type="number"
          step="0.05"
          style="grid-column: span 3"
        />
      </div>
      <p class="hint">0 像镜子一样光滑，1 完全粗糙、不反光。</p>

      <div class="field">
        <label>金属度（0–1）</label>
        <input
          v-model.number="m.metallic"
          type="number"
          step="0.05"
          style="grid-column: span 3"
        />
      </div>
      <p class="hint">0 像塑料或木头，1 像金属。</p>
    </div>

    <div class="toolbar">
      <button class="primary" :disabled="materials.length === 0" @click="apply">应用材质</button>
      <button @click="load">放弃修改并重新读取</button>
    </div>
  </div>
</template>

<style scoped>
.hint {
  margin: -4px 0 12px;
  color: var(--muted);
  font-size: 11px;
  line-height: 1.55;
}
</style>
