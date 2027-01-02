<script setup lang="ts">
import { computed } from 'vue'
import { Handle, Position, useVueFlow } from '@vue-flow/core'
import { CATEGORY_COLOURS } from '../../blueprint/catalog'
import { notifyGraphEdited } from '../../blueprint/editEvents'
import { nodeDefinition } from '../../blueprint/nodes/definitions'
import {
  actorSelectOptions,
  cameraSelectOptions,
} from '../../blueprint/sceneOptions'
import { variableSelectOptions } from '../../blueprint/variableOptions'
import type { NodePortDef } from '../../blueprint/types'

interface NodeData {
  nodeType: string
  fields: Record<string, string | number>
  issue?: 'error' | 'warning'
}

const props = defineProps<{
  id: string
  data: NodeData
  selected?: boolean
}>()

const changed = notifyGraphEdited
const { getEdges } = useVueFlow()

const definition = computed(() => nodeDefinition(props.data.nodeType))
const colour = computed(() => {
  const category = definition.value?.category ?? ''
  return (CATEGORY_COLOURS as Record<string, string>)[category] ?? '#6b7280'
})
const inputs = computed(() => definition.value?.inputs ?? [])
const outputs = computed(() => definition.value?.outputs ?? [])
const fields = computed(() => definition.value?.fields ?? [])

function isConnected(portId: string): boolean {
  return getEdges.value.some((edge) => edge.target === props.id && edge.targetHandle === portId)
}

function showLiteral(port: NodePortDef): boolean {
  return port.type !== 'exec' && !port.objectType && !isConnected(port.id)
}

function literalValue(port: NodePortDef): string | number {
  const value = props.data.fields[port.id]
  if (value !== undefined) return value
  return port.default ?? ''
}

function fieldValue(fieldId: string): string | number {
  const value = props.data.fields[fieldId]
  if (value !== undefined) return value
  return fields.value.find((field) => field.id === fieldId)?.default ?? ''
}

function mutate(key: string, value: string | number): void {
  props.data.fields[key] = value
  changed()
}

function onLiteral(port: NodePortDef, event: Event): void {
  const raw = (event.target as HTMLInputElement | HTMLSelectElement).value
  mutate(port.id, port.type === 'number' ? Number(raw) || 0 : raw)
}

function onField(fieldId: string, event: Event): void {
  const raw = (event.target as HTMLInputElement | HTMLSelectElement).value
  const field = fields.value.find((item) => item.id === fieldId)
  mutate(fieldId, field?.kind === 'number' ? Number(raw) || 0 : raw)
}

const actorOptions = (fieldId: string) => actorSelectOptions(props.data.fields[fieldId])
const cameraOptions = computed(() => cameraSelectOptions(props.data.fields.CAMERA))
</script>

<template>
  <div
    class="bp-node"
    :class="{
      selected,
      'bp-node--error': data.issue === 'error',
      'bp-node--warning': data.issue === 'warning',
    }"
    :style="{ '--bp-colour': colour }"
  >
    <header class="bp-node-header">
      <span class="bp-node-dot"></span>
      <span class="bp-node-title">{{ definition?.label ?? data.nodeType }}</span>
      <span
        v-if="data.issue"
        class="bp-node-issue"
        :title="data.issue === 'error' ? '有错误，见右栏' : '有警告，见右栏'"
      ></span>
    </header>

    <div class="bp-node-body">
      <div class="bp-node-column">
        <div
          v-for="port in inputs"
          :key="port.id"
          class="bp-port"
          :class="`bp-port-${port.type}`"
        >
          <Handle :id="port.id" type="target" :position="Position.Left" class="bp-handle" />
          <span class="bp-port-label">{{ port.label }}</span>
          <select
            v-if="showLiteral(port) && port.type === 'boolean'"
            class="bp-literal nodrag"
            :value="String(literalValue(port))"
            @change="onLiteral(port, $event)"
            @pointerdown.stop
          >
            <option value="true">真</option>
            <option value="false">假</option>
          </select>
          <input
            v-else-if="showLiteral(port)"
            class="bp-literal nodrag"
            :type="port.type === 'number' ? 'number' : 'text'"
            :value="literalValue(port)"
            @input="onLiteral(port, $event)"
            @pointerdown.stop
            @wheel.stop
          />
        </div>
      </div>

      <div class="bp-node-column bp-node-outputs">
        <div
          v-for="port in outputs"
          :key="port.id"
          class="bp-port"
          :class="`bp-port-${port.type}`"
        >
          <span class="bp-port-label">{{ port.label }}</span>
          <Handle :id="port.id" type="source" :position="Position.Right" class="bp-handle" />
        </div>
      </div>
    </div>

    <div v-if="fields.length > 0" class="bp-node-fields">
      <label v-for="field in fields" :key="field.id" class="bp-field">
        <span class="bp-field-label">{{ field.label }}</span>

        <select
          v-if="field.kind === 'select' || field.kind === 'key'"
          class="nodrag"
          :value="String(fieldValue(field.id))"
          @change="onField(field.id, $event)"
        >
          <option v-for="option in field.options ?? []" :key="option.value" :value="option.value">
            {{ option.label }}
          </option>
        </select>

        <select
          v-else-if="field.kind === 'variable'"
          class="nodrag"
          :value="String(fieldValue(field.id))"
          @change="onField(field.id, $event)"
        >
          <option
            v-for="option in variableSelectOptions(fieldValue(field.id))"
            :key="option.value"
            :value="option.value"
          >
            {{ option.label }}
          </option>
        </select>

        <select
          v-else-if="field.kind === 'actor'"
          class="nodrag"
          :value="String(fieldValue(field.id))"
          @change="onField(field.id, $event)"
        >
          <option v-for="option in actorOptions(field.id)" :key="option.value" :value="option.value">
            {{ option.label }}
          </option>
        </select>

        <select
          v-else-if="field.kind === 'camera'"
          class="nodrag"
          :value="String(fieldValue(field.id))"
          @change="onField(field.id, $event)"
        >
          <option v-for="option in cameraOptions" :key="option.value" :value="option.value">
            {{ option.label }}
          </option>
        </select>

        <input
          v-else
          class="nodrag"
          :type="field.kind === 'number' ? 'number' : 'text'"
          :value="fieldValue(field.id)"
          @input="onField(field.id, $event)"
          @pointerdown.stop
          @wheel.stop
        />
      </label>
    </div>
  </div>
</template>
