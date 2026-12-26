<script setup lang="ts">
import { ref, watch } from 'vue'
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

let generation = 0
async function guard(action: (owner: number) => Promise<void>) {
  const owner = generation
  try {
    error.value = null
    await action(owner)
  } catch (e) {
    if (owner === generation) error.value = e instanceof Error ? e.message : String(e)
  }
}

function load() {
  generation++
  materials.value = []
  guard(async owner => {
    const info = await corona.actorInfo(props.scene, props.actor)
    if (owner !== generation) return
    const list = (info.materials ?? []) as MaterialState[]
    materials.value = list.map((m) => ({
      ...m,
      name: (m.name as string) ?? '*',
      base_color: (m.base_color as [number, number, number, number]) ?? [1, 1, 1, 1],
      metallic: (m.metallic as number) ?? 0,
      roughness: (m.roughness as number) ?? 0.5,
    }))
  })
}

function apply() {
  guard(async owner => {
    await corona.setMaterials(
      props.scene,
      props.actor,
      materials.value.map((m) => ({
        ...m,
        name: m.name,
        base_color: m.base_color,
        metallic: m.metallic,
        roughness: m.roughness,
      })),
    )
    if (owner !== generation) return
    emit('changed')
    load()
  })
}

// Actor 切换时复用同一个实例：跟着 props 重新读一次材质。
watch(() => [props.scene, props.actor], load, { immediate: true })
</script>

<template>
  <div>
    <p v-if="error" class="banner">{{ error }}</p>

    <section class="section">
      <div class="section__title">材质</div>
      <p v-if="materials.length === 0" class="hint">
        该 Actor 没有可覆盖的材质，使用模型自带材质。
      </p>

      <div v-for="(m, index) in materials" :key="index" class="material">
        <div class="section__title">{{ m.name === '*' ? '默认材质' : m.name }}</div>

        <div class="field">
          <span class="field__label">基础颜色</span>
          <label class="axis">
            <i class="axis__key">R</i>
            <input v-model.number="m.base_color[0]" type="number" step="0.05" @change="apply" />
          </label>
          <label class="axis">
            <i class="axis__key">G</i>
            <input v-model.number="m.base_color[1]" type="number" step="0.05" @change="apply" />
          </label>
          <label class="axis">
            <i class="axis__key">B</i>
            <input v-model.number="m.base_color[2]" type="number" step="0.05" @change="apply" />
          </label>
        </div>

        <div class="field field--pair">
          <span class="field__label">粗糙度</span>
          <input
            class="input"
            v-model.number="m.roughness"
            type="number"
            step="0.05"
            @change="apply"
          />
          <span class="field__label">金属度</span>
          <input
            class="input"
            v-model.number="m.metallic"
            type="number"
            step="0.05"
            @change="apply"
          />
        </div>
      </div>

      <div class="actions">
        <button class="btn" @click="load">重新读取</button>
      </div>
    </section>
  </div>
</template>


