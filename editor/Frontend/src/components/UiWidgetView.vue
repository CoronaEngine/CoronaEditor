<script setup lang="ts">
import { computed } from 'vue'
import { catalog } from '../ui-editor/catalog'
import type { UiWidget } from '../ui-editor/types'

const props = defineProps<{
  widget: UiWidget
  scale: number
  projectUrl: string
}>()

function px(value: number): string {
  return `${value}px`
}

const imageSource = computed(() => {
  const widget = props.widget
  if (widget.type !== 'image' || widget.src === '') return ''
  const base = props.projectUrl.endsWith('/') ? props.projectUrl : `${props.projectUrl}/`
  return `${base}${widget.src}`
})

const rootStyle = computed<Record<string, string>>(() => {
  const zoom = props.scale
  const widget = props.widget
  const rect = widget.rect
  const style: Record<string, string> = {
    left: px(rect.x * zoom),
    top: px(rect.y * zoom),
    width: px(rect.w * zoom),
    height: px(rect.h * zoom),
  }
  for (const [key, value] of Object.entries(widget.style)) {
    const spec = catalog.value.styles[key]
    if (key === 'fit') continue // object-fit applies to the image inside the widget
    const property = spec.css.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())
    style[property] = spec.unit === 'px' ? px(Number(value) * zoom) : String(value)
  }
  if (widget.type === 'box') style.borderStyle = 'solid'
  if (widget.type === 'button') style.padding = `0 ${px(12 * zoom)}`
  return style
})
</script>

<template>
  <div class="corona-widget" :class="`corona-${widget.type}`" :style="rootStyle">
    <template v-if="widget.type === 'text' || widget.type === 'button'">
      {{ widget.text }}
    </template>
    <template v-else-if="widget.type === 'image'">
      <img
        v-if="imageSource"
        :src="imageSource"
        alt=""
        draggable="false"
        :style="{ objectFit: widget.style.fit }"
      />
      <span v-else class="ui-image-placeholder">图片</span>
    </template>
  </div>
</template>
