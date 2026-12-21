<script setup lang="ts">
import { computed } from 'vue'
import {
  UI_ACTIONS,
  UI_VISIBLE_WHEN,
  type UiAction,
  type UiDocument,
  type UiFontWeight,
  type UiImageFit,
  type UiRect,
  type UiScreen,
  type UiTextAlign,
  type UiVisibleWhen,
  type UiWidget,
} from '../ui-editor/types'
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

const COLOR_RE = /^(#[0-9a-fA-F]{3}|#[0-9a-fA-F]{6}|#[0-9a-fA-F]{8}|transparent)$/
const RECT_LIMITS: Record<keyof UiRect, [number, number]> = {
  x: [-16384, 16384],
  y: [-16384, 16384],
  w: [1, 8192],
  h: [1, 8192],
}
const STYLE_LIMITS: Record<string, [number, number]> = {
  borderWidth: [0, 64],
  borderRadius: [0, 4096],
  opacity: [0, 1],
  fontSize: [6, 512],
}
const FONT_WEIGHTS: UiFontWeight[] = [400, 600, 700]
const TEXT_ALIGNS: UiTextAlign[] = ['left', 'center', 'right']
const IMAGE_FITS: UiImageFit[] = ['contain', 'cover', 'fill']
const VISIBLE_LABELS: Record<UiVisibleWhen, string> = {
  always: '始终显示',
  playing: '游玩中',
  menu: '暂停菜单',
  finished: '结算',
  won: '胜利',
  lost: '失败',
}
const ACTION_LABELS: Record<UiAction, string> = {
  none: '无',
  'menu.close': '关闭菜单',
  save: '保存',
  load: '读取',
  restart: '重开',
  quit: '退出',
}

interface ColorField {
  key: string
  label: string
  value: string
}

const colorFields = computed<ColorField[]>(() => {
  const widget = props.widget
  if (!widget) return []
  if (widget.type === 'box') {
    return [
      { key: 'background', label: '背景', value: widget.style.background },
      { key: 'borderColor', label: '边框', value: widget.style.borderColor },
    ]
  }
  if (widget.type === 'text') {
    return [{ key: 'color', label: '文字颜色', value: widget.style.color }]
  }
  if (widget.type === 'button') {
    return [
      { key: 'background', label: '背景', value: widget.style.background },
      { key: 'color', label: '文字颜色', value: widget.style.color },
    ]
  }
  return []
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
  const [min, max] = RECT_LIMITS[key]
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
  const [min, max] = STYLE_LIMITS[key] ?? [0, Number.MAX_SAFE_INTEGER]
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
  if (!COLOR_RE.test(value)) {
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
  if (!COLOR_RE.test(value)) return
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

function onText(event: Event): void {
  const widget = props.widget
  if (!widget || (widget.type !== 'text' && widget.type !== 'button')) return
  widget.text = (event.target as HTMLInputElement).value
  emit('changed')
}

function onBindSlot(event: Event): void {
  const widget = props.widget
  if (!widget || widget.type !== 'text') return
  const value = (event.target as HTMLInputElement).value
  if (value === '') delete widget.bindSlot
  else widget.bindSlot = value
  emit('changed')
}

function onSrc(event: Event): void {
  const widget = props.widget
  if (!widget || widget.type !== 'image') return
  const input = event.target as HTMLInputElement
  if (!isValidImageSrc(input.value)) {
    input.value = widget.src
    return
  }
  widget.src = input.value
  emit('changed')
}

function onScreenName(event: Event): void {
  props.screen.name = (event.target as HTMLInputElement).value
  emit('changed')
}

function onVisibleWhen(event: Event): void {
  const select = event.target as HTMLSelectElement
  const value = select.value as UiVisibleWhen
  if (!UI_VISIBLE_WHEN.includes(value)) {
    select.value = props.screen.visibleWhen
    return
  }
  props.screen.visibleWhen = value
  emit('changed')
}

function onAction(event: Event): void {
  const widget = props.widget
  const select = event.target as HTMLSelectElement
  if (!widget || widget.type !== 'button') return
  const value = select.value as UiAction
  if (!UI_ACTIONS.includes(value)) {
    select.value = widget.action
    return
  }
  widget.action = value
  emit('changed')
}

function onFontWeight(event: Event): void {
  const widget = props.widget
  const select = event.target as HTMLSelectElement
  if (!widget || (widget.type !== 'text' && widget.type !== 'button')) return
  const value = Number(select.value) as UiFontWeight
  if (!FONT_WEIGHTS.includes(value)) {
    select.value = String(widget.style.fontWeight)
    return
  }
  widget.style.fontWeight = value
  emit('changed')
}

function onTextAlign(event: Event): void {
  const widget = props.widget
  const select = event.target as HTMLSelectElement
  if (!widget || widget.type !== 'text') return
  const value = select.value as UiTextAlign
  if (!TEXT_ALIGNS.includes(value)) {
    select.value = widget.style.textAlign
    return
  }
  widget.style.textAlign = value
  emit('changed')
}

function onFit(event: Event): void {
  const widget = props.widget
  const select = event.target as HTMLSelectElement
  if (!widget || widget.type !== 'image') return
  const value = select.value as UiImageFit
  if (!IMAGE_FITS.includes(value)) {
    select.value = widget.style.fit
    return
  }
  widget.style.fit = value
  emit('changed')
}

function onResolution(key: 'width' | 'height', event: Event): void {
  const input = event.target as HTMLInputElement
  const parsed = parseNumber(event)
  if (parsed === null) {
    input.value = String(props.document.resolution[key])
    return
  }
  const value = Math.round(Math.min(8192, Math.max(320, parsed)))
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
            maxlength="128"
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

      <section v-if="widget.type === 'text'" class="section">
        <div class="section__title">文本</div>
        <div class="field field--single">
          <span class="field__label">文字</span>
          <input
            class="input"
            data-field="text"
            :value="widget.text"
            maxlength="2000"
            @change="onText"
          >
        </div>
        <div class="field field--single">
          <span class="field__label">槽位</span>
          <input
            class="input"
            data-field="bindSlot"
            :value="widget.bindSlot ?? ''"
            maxlength="128"
            @change="onBindSlot"
          >
        </div>
      </section>

      <section v-else-if="widget.type === 'button'" class="section">
        <div class="section__title">按钮</div>
        <div class="field field--single">
          <span class="field__label">文字</span>
          <input
            class="input"
            data-field="text"
            :value="widget.text"
            maxlength="2000"
            @change="onText"
          >
        </div>
        <div class="field field--single">
          <span class="field__label">动作</span>
          <select class="select" data-field="action" :value="widget.action" @change="onAction">
            <option v-for="action in UI_ACTIONS" :key="action" :value="action">
              {{ ACTION_LABELS[action] }}
            </option>
          </select>
        </div>
      </section>

      <section v-else-if="widget.type === 'image'" class="section">
        <div class="section__title">图片</div>
        <div class="field field--single">
          <span class="field__label">路径</span>
          <input
            class="input"
            data-field="src"
            :value="widget.src"
            maxlength="512"
            placeholder="assets/ui/icon.png"
            @change="onSrc"
          >
        </div>
      </section>

      <section class="section">
        <div class="section__title">样式</div>
        <div v-for="item in colorFields" :key="item.key" class="field field--single">
          <span class="field__label">{{ item.label }}</span>
          <span class="ui-inspector__color-row">
            <input
              type="color"
              :value="pickerValue(item.value)"
              :aria-label="item.label"
              @change="onColorPicker(item.key, $event)"
            >
            <input
              class="input"
              :data-field="`style.${item.key}`"
              :value="item.value"
              @change="onColorText(item.key, $event)"
            >
          </span>
        </div>

        <template v-if="widget.type === 'box'">
          <div class="field field--single">
            <span class="field__label">边框宽</span>
            <input
              class="input"
              type="number"
              data-field="style.borderWidth"
              :value="widget.style.borderWidth"
              min="0"
              max="64"
              step="1"
              @change="onStyleNumber('borderWidth', $event)"
            >
          </div>
          <div class="field field--single">
            <span class="field__label">圆角</span>
            <input
              class="input"
              type="number"
              data-field="style.borderRadius"
              :value="widget.style.borderRadius"
              min="0"
              max="4096"
              step="1"
              @change="onStyleNumber('borderRadius', $event)"
            >
          </div>
          <div class="field field--single">
            <span class="field__label">不透明度</span>
            <input
              class="input"
              type="number"
              data-field="style.opacity"
              :value="widget.style.opacity"
              min="0"
              max="1"
              step="0.01"
              @change="onStyleNumber('opacity', $event)"
            >
          </div>
        </template>

        <template v-else-if="widget.type === 'text'">
          <div class="field field--single">
            <span class="field__label">字号</span>
            <input
              class="input"
              type="number"
              data-field="style.fontSize"
              :value="widget.style.fontSize"
              min="6"
              max="512"
              step="1"
              @change="onStyleNumber('fontSize', $event)"
            >
          </div>
          <div class="field field--single">
            <span class="field__label">粗细</span>
            <select
              class="select"
              data-field="style.fontWeight"
              :value="String(widget.style.fontWeight)"
              @change="onFontWeight"
            >
              <option v-for="weight in FONT_WEIGHTS" :key="weight" :value="weight">
                {{ weight }}
              </option>
            </select>
          </div>
          <div class="field field--single">
            <span class="field__label">对齐</span>
            <select
              class="select"
              data-field="style.textAlign"
              :value="widget.style.textAlign"
              @change="onTextAlign"
            >
              <option v-for="align in TEXT_ALIGNS" :key="align" :value="align">
                {{ align }}
              </option>
            </select>
          </div>
        </template>

        <template v-else-if="widget.type === 'image'">
          <div class="field field--single">
            <span class="field__label">填充</span>
            <select
              class="select"
              data-field="style.fit"
              :value="widget.style.fit"
              @change="onFit"
            >
              <option v-for="fit in IMAGE_FITS" :key="fit" :value="fit">{{ fit }}</option>
            </select>
          </div>
          <div class="field field--single">
            <span class="field__label">不透明度</span>
            <input
              class="input"
              type="number"
              data-field="style.opacity"
              :value="widget.style.opacity"
              min="0"
              max="1"
              step="0.01"
              @change="onStyleNumber('opacity', $event)"
            >
          </div>
        </template>

        <template v-else>
          <div class="field field--single">
            <span class="field__label">字号</span>
            <input
              class="input"
              type="number"
              data-field="style.fontSize"
              :value="widget.style.fontSize"
              min="6"
              max="512"
              step="1"
              @change="onStyleNumber('fontSize', $event)"
            >
          </div>
          <div class="field field--single">
            <span class="field__label">粗细</span>
            <select
              class="select"
              data-field="style.fontWeight"
              :value="String(widget.style.fontWeight)"
              @change="onFontWeight"
            >
              <option v-for="weight in FONT_WEIGHTS" :key="weight" :value="weight">
                {{ weight }}
              </option>
            </select>
          </div>
          <div class="field field--single">
            <span class="field__label">圆角</span>
            <input
              class="input"
              type="number"
              data-field="style.borderRadius"
              :value="widget.style.borderRadius"
              min="0"
              max="4096"
              step="1"
              @change="onStyleNumber('borderRadius', $event)"
            >
          </div>
        </template>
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
            maxlength="128"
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
            <option v-for="condition in UI_VISIBLE_WHEN" :key="condition" :value="condition">
              {{ VISIBLE_LABELS[condition] }}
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
            min="320"
            max="8192"
            step="1"
            @change="onResolution('width', $event)"
          >
          <input
            class="input"
            type="number"
            data-field="resolutionHeight"
            :value="document.resolution.height"
            min="320"
            max="8192"
            step="1"
            @change="onResolution('height', $event)"
          >
        </div>
      </section>
    </template>
  </div>
</template>
