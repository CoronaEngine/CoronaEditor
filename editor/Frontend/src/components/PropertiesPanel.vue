<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue'
import { reflection, type ReflectionSchema, type RemoteObject } from '../reflection'
import { useConflictResolver } from '../core/conflicts'
import { recordEdit } from '../core/operations'
import { fieldAt, replaceAt, type FieldPath } from '../core/sceneHistory'
import InspectorField from './InspectorField.vue'
import { sameValue } from '../core/panelHistory'
import type { Transform } from '../corona'

const resolveConflict = useConflictResolver()
const props = defineProps<{ scene: number; actor: number }>()
const emit = defineEmits<{
  (e: 'changed'): void
  (e: 'transform', scene: number, actor: number, pose: Transform): void
  (e: 'footChanged', id: number): void
  (e: 'accepted', change: { scene: number; actor: number; path: FieldPath; before: unknown; after: unknown }): void
}>()

const error = ref<string | null>(null)
const info = shallowRef<Record<string, unknown>>({})
const schema = shallowRef<ReflectionSchema>()
const fields = ref<string[]>([])
const groups = ref<string[]>([])
const groupLabels: Record<string, string> = { transform: '变换', mechanics: '物理' }
const rollback = ref(0)
const hasBody = computed(() => info.value.has_body !== false)
let writes = Promise.resolve()
const pending = ref(0)
function acceptTransform(scene: number, actor: number, transform: Transform) {
  if (scene !== props.scene || actor !== props.actor || pending.value || !selected.value) return
  info.value = { ...info.value, transform }
}
defineExpose({ isWriting: () => pending.value > 0, acceptTransform })

const footBone = ref('')
const foot = reactive({ chain: 3, damping: 0.88, decay: 0.8 })
const selected = shallowRef<RemoteObject>()
const footTools = ref(false)

let revision = 0
onBeforeUnmount(() => {
  revision++
  selected.value = undefined
})
async function load() {
  const current = ++revision
  try {
    error.value = null
    const { scene, actor: id } = props
    const api = await reflection.bind()
    if (current !== revision) return
    const object = api.actor(scene, id)
    const propsByName = object.properties
    // Position and rotation are aliases of transform. Avoid reading object references as values.
    const editable = Object.entries(propsByName).filter(([name, property]) => {
      if (['position', 'rotation', 'has_body', 'materials'].includes(name)) return false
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
    footTools.value = !!(object.methods.set_foot_plant && object.methods.clear_foot_plant)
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
  const record = recordEdit
  const target = { documentId: props.scene, objectId: props.actor, property: path.join('.') }
  pending.value++
  writes = writes.then(async () => {
    if (object !== selected.value) return
    error.value = null
    return record.withActor(target, async lease => {
      if (object !== selected.value) return
      // Re-read siblings before submitting a compound transform or physics property.
      let latest = await object.properties[name].get()
      if (object !== selected.value) return
      const before = fieldAt(latest, rest)
      const original = fieldAt(info.value[name], rest)
      // Transform components round-trip through native float32. Keep other fields exact.
      const equal = name === 'transform' ? sameValue :
        (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
      if (!equal(before, original) && !equal(before, value)) {
        const choice = await resolveConflict({
          title: '物体属性已被修改',
          subject: String(info.value.name || 'Actor #' + target.objectId),
          fields: [{ path: path.map(String), before, after: value }],
          allowRemote: true, cancelHint: '取消将放弃本次输入并刷新该属性。',
        })
        if (object !== selected.value) return
        latest = await object.properties[name].get()
        if (object !== selected.value) return
        const actual = fieldAt(latest, rest)
        const changedAgain = !equal(actual, before)
        const keepLocal = choice === 'local' && !changedAgain
        record({ domain: 'scene', action: changedAgain ? 'conflict.stale' : 'conflict.' + choice,
          target, before, after: keepLocal ? value : actual })
        if (!keepLocal) {
          if (changedAgain) error.value = '等待确认时属性再次变化，已刷新最新值，请重新编辑。'
          info.value = { ...info.value, [name]: latest }
          rollback.value++
          return
        }
      }
      const next = replaceAt(latest, rest, value)
      lease.check()
      await object.properties[name].set(next, lease.operationId)
      record({ domain: 'scene', action: 'property.update', target, before, after: value }, lease)
      if (object !== selected.value) return
      emit('accepted', { scene: props.scene, actor: props.actor, path, before, after: value })
      info.value = { ...info.value, [name]: next }
      if (name === 'transform') emit('transform', props.scene, props.actor, next as Transform)
      emit('changed')
    })
  }).catch(e => {
    if (object !== selected.value) return
    error.value = e instanceof Error ? e.message : String(e)
    rollback.value++
  }).finally(() => { pending.value-- })
}

async function applyFootPlant() {
  if (!footBone.value.trim()) return
  if (!hasBody.value) {
    error.value = '该对象没有物理刚体，脚部 IK 不可用'
    return
  }
  try {
    error.value = null
    if (!selected.value) return
    const record = recordEdit
    const target = { documentId: props.scene, objectId: props.actor }
    const args = [footBone.value, foot.chain, foot.damping, foot.decay]
    const actor = selected.value
    await record.withResource({ ...target, property: 'footPlant' }, async lease => {
      if (actor !== selected.value) return
      lease.check()
      await actor.methods.set_foot_plant({ args, operationId: lease.operationId })
      record({ domain: 'scene', action: 'footPlant.set', target, after: args }, lease)
      if (record === recordEdit) emit('footChanged', target.objectId)
    })
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

async function clearFootPlant() {
  try {
    error.value = null
    if (!selected.value) return
    const record = recordEdit
    const target = { documentId: props.scene, objectId: props.actor }
    const bone = footBone.value
    const actor = selected.value
    await record.withResource({ ...target, property: 'footPlant' }, async lease => {
      if (actor !== selected.value) return
      lease.check()
      await actor.methods.clear_foot_plant({ args: [bone], operationId: lease.operationId })
      record({ domain: 'scene', action: 'footPlant.clear', target, before: bone }, lease)
    })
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


