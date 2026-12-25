<script setup lang="ts">
import { computed } from 'vue'
import type { ReflectionSchema } from '../reflection'

const props = defineProps<{
  schema: ReflectionSchema
  type: string
  value: unknown
  path: (string | number)[]
  readonly: boolean
  commit: (path: (string | number)[], value: unknown) => void
}>()

const labels: Record<string, string> = {
  name: '名称', visible: '可见', position: '位置', rotation: '旋转°', scale: '缩放',
  body: '刚体类型', mass: '质量（kg）', restitution: '恢复系数', damping: '阻尼系数',
  lock_linear: '线性锁定', lock_angular: '角度锁定',
}
const enumLabels: Record<string, string> = {
  dynamic: '动态', kinematic: '运动学', static: '静态', phantom: '幽灵',
}
const steps: Record<string, number> = { damping: 0.01, restitution: 0.05, mass: 0.1 }
const key = computed(() => String(props.path.at(-1)))
const label = computed(() => labels[key.value] ?? key.value)
const address = computed(() => props.path.join('.'))
const kind = computed(() => props.type.replace(/^optional<(.+)>$/, '$1'))
const choices = computed(() => props.schema.enums[kind.value])
const members = computed(() => props.schema.structures[kind.value])
const integer = computed(() => /^u?int(8|16|32|64)$/.test(kind.value))
const wide = computed(() => integer.value && kind.value.endsWith('64'))
const axes = ['X', 'Y', 'Z']
const vector = computed(() => kind.value === 'Vec3' || kind.value === 'Rotation')
const locks = computed(() => kind.value === 'list<bool>' && Array.isArray(props.value)
  && props.value.length === 3 && ['lock_linear', 'lock_angular'].includes(key.value))

function child(index: string | number) {
  return (props.value as Record<string, unknown>)[index]
}

function axisKey(i: number) {
  return kind.value === 'Rotation' ? ['pitch', 'yaw', 'roll'][i] : i
}

function axisValue(i: number) {
  const value = Number(child(axisKey(i)) ?? 0)
  return kind.value === 'Rotation' ? Number((value * 180 / Math.PI).toFixed(6)) : value
}

function changeNumber(event: Event, axis?: number) {
  const input = event.target as HTMLInputElement
  const text = input.value.trim()
  if (!text || !Number.isFinite(Number(text)) || (integer.value && !/^-?\d+$/.test(text))) {
    input.value = String(axis === undefined ? props.value : axisValue(axis))
    return
  }
  if (props.readonly) return
  if (axis === undefined) {
    props.commit(props.path, wide.value ? BigInt(text) : Number(text))
  } else {
    const value = kind.value === 'Rotation' ? Number(text) * Math.PI / 180 : Number(text)
    props.commit([...props.path, axisKey(axis)], value)
  }
}

function change(event: Event, index?: number) {
  const input = event.target as HTMLInputElement
  if (props.readonly) return
  if (address.value === 'name' && !input.value.trim()) {
    input.value = String(props.value)
    return
  }
  const path = index === undefined ? props.path : [...props.path, index]
  props.commit(path, input.type === 'checkbox' ? input.checked : input.value)
}
</script>

<template>
  <div v-if="value == null" class="field field--single">
    <span class="field__label">{{ label }}</span><span class="hint">未设置</span>
  </div>
  <div v-else-if="vector || locks" class="field">
    <span class="field__label">{{ label }}</span>
    <label v-for="(axis, i) in axes" :key="axis" :class="locks ? 'check' : 'axis'">
      <template v-if="locks">
        <input type="checkbox" :checked="!!child(i)" :disabled="readonly"
          :aria-label="label + ' ' + axis" :data-path="address + '.' + i" @change="change($event, i)" />
        {{ axis }}
      </template>
      <template v-else>
        <i class="axis__key">{{ axis }}</i>
        <input type="number" :step="kind === 'Rotation' ? 1 : 0.1" :value="axisValue(i)" :readonly="readonly"
          :aria-label="label + ' ' + axis" :data-path="address + '.' + axisKey(i)" @change="changeNumber($event, i)" />
      </template>
    </label>
  </div>
  <div v-else-if="kind.startsWith('list<') && Array.isArray(value)" class="nested">
    <div class="hint">{{ label }} ({{ value.length }})</div>
    <InspectorField v-for="(item, i) in value" :key="i" :schema="schema" :type="kind.slice(5, -1)"
      :value="item" :path="[...path, i]" :readonly="readonly" :commit="commit" />
  </div>
  <div v-else-if="members" :class="{ nested: path.length > 1 }">
    <div v-if="path.length > 1" class="hint">{{ label }}</div>
    <InspectorField v-for="(fieldType, field) in members" :key="field" :schema="schema" :type="fieldType"
      :value="child(field)" :path="[...path, field]" :readonly="readonly" :commit="commit" />
  </div>
  <label v-else class="field field--single">
    <span class="field__label" :title="label">{{ label }}</span>
    <select v-if="choices" class="select" :data-path="address" :disabled="readonly" :value="value" @change="change($event)">
      <option v-for="choice in choices" :key="choice" :value="choice">{{ enumLabels[choice] ?? choice }}</option>
    </select>
    <input v-else-if="kind === 'bool'" type="checkbox" :data-path="address" :disabled="readonly"
      :checked="!!value" @change="change($event)" />
    <input v-else-if="kind === 'string'" class="input" type="text" :data-path="address" :readonly="readonly"
      :value="value" @change="change($event)" @keydown.enter.prevent="($event.target as HTMLInputElement).blur()" />
    <input v-else-if="integer || kind === 'double' || kind === 'float'" class="input"
      :type="wide ? 'text' : 'number'" :inputmode="integer ? 'numeric' : 'decimal'" :data-path="address"
      :step="integer ? 1 : steps[key] ?? 'any'" :readonly="readonly" :value="String(value)" @change="changeNumber($event)" />
    <span v-else class="hint">{{ value }}</span>
  </label>
</template>

<style scoped>
.nested { padding-left: 8px; border-left: 1px solid var(--c-line-control); }
.field__label { overflow: hidden; text-overflow: ellipsis; }
input[type="checkbox"] { justify-self: start; }
</style>
