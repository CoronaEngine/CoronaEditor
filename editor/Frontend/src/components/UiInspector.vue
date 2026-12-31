<script setup lang="ts">
import { computed } from 'vue'
import { catalog } from '../ui-editor/catalog'
import type { UiDocument, UiRect, UiScreen, UiVisibleWhen, UiWidget } from '../ui-editor/types'
import { isValidImageSrc } from '../ui-editor/validation'

const props = defineProps<{
  document: UiDocument
  screen: UiScreen
  widget: UiWidget | null
}>()

const emit = defineEmits<{
  (event: 'changed'): void
  (event: 'delete-screen'): void
}>()

const colorPattern = computed(() => new RegExp(catalog.value.colorPattern))
const fields = computed(() => {
  const widget = props.widget
  if (!widget) return []
  const spec = catalog.value.widgets[widget.type]
  const values = widget as unknown as Record<string, string>
  return Object.keys(catalog.value.fields)
    .filter(key => Object.hasOwn(spec.defaults, key) || spec.optional.includes(key))
    .map(key => ({ key, label: catalog.value.fields[key], value: values[key] ?? '' }))
})

const styles = computed(() => {
  const widget = props.widget
  if (!widget) return []
  const values = widget.style as unknown as Record<string, string | number>
  return Object.keys(catalog.value.widgets[widget.type].defaults.style)
    .map(key => ({ key, spec: catalog.value.styles[key], value: values[key] }))
})

function parseNumber(event: Event): number | null {
  const raw = (event.target as HTMLInputElement).value.trim()
  if (raw === '') return null
  const value = Number(raw)
  return Number.isFinite(value) ? value : null
}

function onRectChange(key: keyof UiRect, event: Event): void {
  const widget = props.widget
  const input = event.target as HTMLInputElement
  if (!widget) return
  const parsed = parseNumber(event)
  if (parsed === null) {
    input.value = String(widget.rect[key])
    return
  }
  const [low, max] = catalog.value.rect[key]
  const min = catalog.value.positiveDimensions.includes(key) ? 1 : low
  const value = Math.round(Math.min(max, Math.max(min, parsed)))
  widget.rect[key] = value
  input.value = String(value)
  emit('changed')
}

function onStyleNumber(key: string, event: Event): void {
  const widget = props.widget
  const input = event.target as HTMLInputElement
  if (!widget) return
  const style = widget.style as unknown as Record<string, number>
  const parsed = parseNumber(event)
  if (parsed === null) {
    input.value = String(style[key])
    return
  }
  const spec = catalog.value.styles[key]
  if (spec.kind !== 'number') return
  const { min, max } = spec
  const value = Math.min(max, Math.max(min, parsed))
  style[key] = value
  input.value = String(value)
  emit('changed')
}

function onColorText(key: string, event: Event): void {
  const widget = props.widget
  const input = event.target as HTMLInputElement
  if (!widget) return
  const style = widget.style as unknown as Record<string, string>
  const value = input.value.trim()
  if (!colorPattern.value.test(value)) {
    input.value = style[key] ?? ''
    return
  }
  style[key] = value
  emit('changed')
}

function onColorPicker(key: string, event: Event): void {
  const widget = props.widget
  if (!widget) return
  const value = (event.target as HTMLInputElement).value
  if (!colorPattern.value.test(value)) return
  const style = widget.style as unknown as Record<string, string>
  const previous = style[key] ?? ''
  const previousHasAlpha = /^#[0-9a-fA-F]{8}$/.test(previous)
  style[key] = previousHasAlpha && /^#[0-9a-fA-F]{6}$/.test(value)
    ? `${value}${previous.slice(7)}`
    : value
  emit('changed')
}

function pickerValue(value: string): string {
  if (value === 'transparent') return '#000000'
  if (/^#[0-9a-fA-F]{3}$/.test(value)) {
    return `#${value[1]}${value[1]}${value[2]}${value[2]}${value[3]}${value[3]}`
  }
  if (/^#[0-9a-fA-F]{8}$/.test(value)) return value.slice(0, 7)
  return value
}

function onName(event: Event): void {
  const widget = props.widget
  if (!widget) return
  widget.name = (event.target as HTMLInputElement).value
  emit('changed')
}

function onField(key: string, event: Event): void {
  const widget = props.widget
  if (!widget) return
  const values = widget as unknown as Record<string, string>
  const input = event.target as HTMLInputElement
  if ((key === 'src' && !isValidImageSrc(input.value)) ||
      (key === 'action' && !Object.hasOwn(catalog.value.actions, input.value))) {
    input.value = values[key]
    return
  }
  if (!input.value && catalog.value.widgets[widget.type].optional.includes(key)) delete values[key]
  else values[key] = input.value
  emit('changed')
}

function onStyleSelect(key: string, event: Event): void {
  const widget = props.widget
  const spec = catalog.value.styles[key]
  if (!widget || spec.kind !== 'select') return
  const style = widget.style as unknown as Record<string, string | number>
  const select = event.target as HTMLSelectElement
  const value = spec.options.find(option => String(option) === select.value)
  if (value === undefined) {
    select.value = String(style[key])
    return
  }
  style[key] = value
  emit('changed')
}

function onScreenName(event: Event): void {
  props.screen.name = (event.target as HTMLInputElement).value
  emit('changed')
}

function onVisibleWhen(event: Event): void {
  const select = event.target as HTMLSelectElement
  const value = select.value as UiVisibleWhen
  if (!Object.hasOwn(catalog.value.visibleWhen, value)) {
    select.value = props.screen.visibleWhen
    return
  }
  props.screen.visibleWhen = value
  emit('changed')
}

function onResolution(key: 'width' | 'height', event: Event): void {
  const input = event.target as HTMLInputElement
  const parsed = parseNumber(event)
  if (parsed === null) {
    input.value = String(props.document.resolution[key])
    return
  }
  const [min, max] = catalog.value.limits.resolution
  const value = Math.round(Math.min(max, Math.max(min, parsed)))
  props.document.resolution[key] = value
  input.value = String(value)
  emit('changed')
}
</script>

<template>
  <div class="ui-inspector">
    <template v-if="widget">
      <section class="section">
        <div class="section__title">控件</div>
        <div class="field field--single">
          <span class="field__label">名称</span>
          <input
            class="input"
            data-field="name"
            :value="widget.name"
            :maxlength="catalog.limits.name"
            @change="onName"
          >
        </div>
        <div class="field">
          <span class="field__label">位置</span>
          <input
            class="input"
            type="number"
            data-field="x"
            :value="widget.rect.x"
            step="1"
            @change="onRectChange('x', $event)"
          >
          <input
            class="input"
            type="number"
            data-field="y"
            :value="widget.rect.y"
            step="1"
            @change="onRectChange('y', $event)"
          >
        </div>
        <div class="field">
          <span class="field__label">尺寸</span>
          <input
            class="input"
            type="number"
            data-field="w"
            :value="widget.rect.w"
            step="1"
            @change="onRectChange('w', $event)"
          >
          <input
            class="input"
            type="number"
            data-field="h"
            :value="widget.rect.h"
            step="1"
            @change="onRectChange('h', $event)"
          >
        </div>
      </section>

      <section v-if="fields.length" class="section">
        <div class="section__title">{{ catalog.widgets[widget.type].defaults.name }}</div>
        <div v-for="item in fields" :key="item.key" class="field field--single">
          <span class="field__label">{{ item.label }}</span>
          <select v-if="item.key === 'action'" class="select" :data-field="item.key"
                  :value="item.value" @change="onField(item.key, $event)">
            <option v-for="(label, action) in catalog.actions" :key="action" :value="action">
              {{ label }}
            </option>
          </select>
          <input v-else class="input" :data-field="item.key" :value="item.value"
                 :maxlength="item.key === 'text' ? catalog.limits.text : item.key === 'bindSlot' ? catalog.limits.bindSlot : undefined"
                 :placeholder="item.key === 'src' ? 'assets/ui/icon.png' : undefined"
                 @change="onField(item.key, $event)">
        </div>
      </section>

      <section class="section">
        <div class="section__title">样式</div>
        <div v-for="{ key, spec, value } in styles" :key="key" class="field field--single">
          <span class="field__label">{{ spec.label }}</span>
          <span v-if="spec.kind === 'color'" class="ui-inspector__color-row">
            <input type="color" :value="pickerValue(String(value))" :aria-label="spec.label"
                   @change="onColorPicker(key, $event)">
            <input class="input" :data-field="`style.${key}`" :value="value"
                   @change="onColorText(key, $event)">
          </span>
          <select v-else-if="spec.kind === 'select'" class="select" :data-field="`style.${key}`"
                  :value="String(value)" @change="onStyleSelect(key, $event)">
            <option v-for="option in spec.options" :key="option" :value="option">{{ option }}</option>
          </select>
          <input v-else class="input" type="number" :data-field="`style.${key}`" :value="value"
                 :min="spec.min" :max="spec.max" :step="spec.step" @change="onStyleNumber(key, $event)">
        </div>
      </section>
    </template>

    <template v-else>
      <section class="section">
        <div class="section__title">界面</div>
        <div class="field field--single">
          <span class="field__label">名称</span>
          <input
            class="input"
            data-field="screenName"
            :value="screen.name"
            :maxlength="catalog.limits.name"
            @change="onScreenName"
          >
        </div>
        <div class="field field--single">
          <span class="field__label">显示</span>
          <select
            class="select"
            data-field="visibleWhen"
            :value="screen.visibleWhen"
            @change="onVisibleWhen"
          >
            <option v-for="(label, condition) in catalog.visibleWhen" :key="condition" :value="condition">
              {{ label }}
            </option>
          </select>
        </div>
        <button
          type="button"
          class="btn btn--danger btn--small"
          data-field="delete-screen"
          @click="emit('delete-screen')"
        >
          删除界面
        </button>
      </section>

      <section class="section">
        <div class="section__title">设计分辨率</div>
        <div class="field field--wide">
          <span class="field__label">宽 / 高</span>
          <input
            class="input"
            type="number"
            data-field="resolutionWidth"
            :value="document.resolution.width"
            :min="catalog.limits.resolution[0]"
            :max="catalog.limits.resolution[1]"
            step="1"
            @change="onResolution('width', $event)"
          >
          <input
            class="input"
            type="number"
            data-field="resolutionHeight"
            :value="document.resolution.height"
            :min="catalog.limits.resolution[0]"
            :max="catalog.limits.resolution[1]"
            step="1"
            @change="onResolution('height', $event)"
          >
        </div>
      </section>
    </template>
  </div>
</template>
