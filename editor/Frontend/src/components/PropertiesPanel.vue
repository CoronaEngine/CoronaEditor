<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue'
import { connectionVersion, on } from '../editorRpc'
import { reflection, type ReflectionSchema, type RemoteObject } from '../reflection'
import InspectorField from './InspectorField.vue'

const props = defineProps<{ scene: number; actor: number }>()
const emit = defineEmits<{ (e: 'changed'): void }>()

const error = ref<string | null>(null)
const info = shallowRef<Record<string, unknown>>({})
const schema = shallowRef<ReflectionSchema>()
const fields = ref<string[]>([])
const groups = ref<string[]>([])
const groupLabels: Record<string, string> = { transform: '变换', mechanics: '物理' }
const rollback = ref(0)
const hasBody = computed(() => info.value.has_body !== false)
let writes = Promise.resolve()

const footBone = ref('')
const foot = reactive({ chain: 3, damping: 0.88, decay: 0.8 })
const selected = shallowRef<RemoteObject>()
const footTools = ref(false)

// Rebuild just the edited path. Resolve against the latest accepted value when queued edits run.
function replaceAt(source: unknown, path: (string | number)[], value: unknown): unknown {
  if (!path.length) return value
  const [key, ...rest] = path
  if (Array.isArray(source)) {
    const copy = source.slice()
    copy[Number(key)] = replaceAt(copy[Number(key)], rest, value)
    return copy
  }
  const record = source as Record<string, unknown>
  return { ...record, [key]: replaceAt(record[key], rest, value) }
}

let revision = 0
let version = connectionVersion()
const unsubscribe = on('scene.changed', () => {
  // Rebind the selected object after a reconnect without resetting drafts on ordinary changes.
  if (version !== connectionVersion()) resetSelection()
})
onBeforeUnmount(() => {
  revision++
  selected.value = undefined
  unsubscribe()
})
async function load() {
  const current = ++revision
  try {
    error.value = null
    version = connectionVersion()
    const { scene, actor: id } = props
    const api = await reflection.bind()
    if (current !== revision) return
    const object = api.actor(scene, id)
    const propsByName = object.properties
    // Position and rotation are aliases of transform. Avoid reading object references as values.
    const editable = Object.entries(propsByName).filter(([name, property]) => {
      if (['position', 'rotation', 'has_body'].includes(name)) return false
      const leaf = property.type.replace(/(?:optional|list)</g, '').replace(/>/g, '')
      if (Object.hasOwn(api.schema.types, leaf)) return false
      return property.writable || ['name', 'transform', 'mechanics', 'visible'].includes(name)
    })
    const grouped = editable.filter(([, property]) => Object.hasOwn(api.schema.structures, property.type))
      .map(([name]) => name)
    const basic = editable.map(([name]) => name).filter(name => !grouped.includes(name))
    const names = [...new Set(['name', 'has_body', 'transform', ...basic, ...grouped])]
      .filter(name => name !== 'mechanics' && propsByName[name])
    const actor = await object.read(names)
    if (current !== revision) return
    if (actor.has_body !== false && propsByName.mechanics) {
      actor.mechanics = await propsByName.mechanics.get()
      if (current !== revision) return
    }
    schema.value = api.schema
    fields.value = basic
    groups.value = ['transform', 'mechanics', ...grouped.filter(name => !(name in groupLabels))]
      .filter(name => grouped.includes(name))
    selected.value = object
    footTools.value = !!(api.functions['actor.set_foot_plant'] && api.functions['actor.clear_foot_plant'])
    info.value = actor
  } catch (e) {
    if (current !== revision) return
    error.value = e instanceof Error ? e.message : String(e)
  }
}

function commit(path: (string | number)[], value: unknown) {
  const object = selected.value
  const [name, ...rest] = path
  if (typeof name !== 'string' || !object?.properties[name]?.writable) return
  if (name === 'mechanics' && !hasBody.value) return
  writes = writes.then(async () => {
    if (object !== selected.value) return
    error.value = null
    const next = replaceAt(info.value[name], rest, value)
    await object.properties[name].set(next)
    if (object !== selected.value) return
    info.value = { ...info.value, [name]: next }
    emit('changed')
  }).catch(e => {
    if (object !== selected.value) return
    error.value = e instanceof Error ? e.message : String(e)
    rollback.value++
  })
}

async function applyFootPlant() {
  if (!footBone.value.trim()) return
  if (!hasBody.value) {
    error.value = '该对象没有物理刚体，脚部 IK 不可用'
    return
  }
  try {
    error.value = null
    const args = [props.scene, props.actor, footBone.value, foot.chain, foot.damping, foot.decay]
    const api = await reflection.bind()
    await api.functions['actor.set_foot_plant']({ args })
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

async function clearFootPlant() {
  try {
    error.value = null
    const args = [props.scene, props.actor, footBone.value]
    const api = await reflection.bind()
    await api.functions['actor.clear_foot_plant']({ args })
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

// Actor 切换时同一个组件实例会被复用：必须跟着 props 重新读一次，否则面板停在旧对象上。
function resetSelection() {
  selected.value = undefined
  writes = Promise.resolve()
  info.value = {}
  footBone.value = ''
  Object.assign(foot, { chain: 3, damping: 0.88, decay: 0.8 })
  void load()
}
watch(() => [props.scene, props.actor], resetSelection, { immediate: true })
</script>

<template>
  <div>
    <p v-if="error" class="banner">{{ error }}</p>

    <template v-if="schema && selected">
      <header class="object-head">
        <span class="object-head__type">模型</span>
        <span class="object-head__name">{{ info.name }}</span>
      </header>

      <section class="section" :key="'basic-' + rollback">
        <div class="section__title">模型</div>
        <InspectorField v-for="name in fields" :key="name" :schema="schema"
          :path="[name]" :type="selected.properties[name].type" :value="info[name]"
          :readonly="!selected.properties[name].writable" :commit="commit" />
      </section>

      <section v-for="name in groups" :key="name + rollback" class="section">
        <div class="section__title">{{ groupLabels[name] ?? name }}</div>
        <p v-if="name === 'mechanics' && !hasBody" class="hint">该对象没有物理刚体，物理参数不可改。</p>
        <fieldset class="section__fields" :disabled="!selected.properties[name].writable || (name === 'mechanics' && !hasBody)">
          <InspectorField v-if="name !== 'mechanics' || hasBody" :schema="schema"
            :path="[name]" :type="selected.properties[name].type" :value="info[name]"
            :readonly="!selected.properties[name].writable" :commit="commit" />
        </fieldset>
      </section>

      <section v-if="footTools" class="section">
        <div class="section__title">脚部 IK</div>
        <p v-if="!hasBody" class="hint">该对象没有物理刚体（创建时未启用），脚部 IK 需要刚体驱动。</p>
        <fieldset class="section__fields" :disabled="!hasBody">
        <div class="field field--single">
          <span class="field__label">末端效应器</span>
          <input class="input" v-model="footBone" type="text" @change="applyFootPlant" />
        </div>
        <div class="field field--pair">
          <span class="field__label">骨骼链长度</span>
          <input
            class="input"
            v-model.number="foot.chain"
            type="number"
            min="2"
            max="64"
            @change="applyFootPlant"
          />
          <span class="field__label">阻尼系数</span>
          <input
            class="input"
            v-model.number="foot.damping"
            type="number"
            step="0.01"
            @change="applyFootPlant"
          />
        </div>
        <div class="actions">
          <button class="btn" @click="clearFootPlant">清除</button>
        </div>
        </fieldset>
      </section>

    </template>
  </div>
</template>


