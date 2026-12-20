<script setup lang="ts">
import { computed } from 'vue'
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
  if (widget.type === 'box') {
    style.background = widget.style.background
    style.border = `${widget.style.borderWidth * zoom}px solid ${widget.style.borderColor}`
    style.borderRadius = px(widget.style.borderRadius * zoom)
    style.opacity = String(widget.style.opacity)
  } else if (widget.type === 'text') {
    style.color = widget.style.color
    style.fontSize = px(widget.style.fontSize * zoom)
    style.fontWeight = String(widget.style.fontWeight)
    style.textAlign = widget.style.textAlign
  } else if (widget.type === 'image') {
    style.opacity = String(widget.style.opacity)
  } else {
    style.background = widget.style.background
    style.color = widget.style.color
    style.fontSize = px(widget.style.fontSize * zoom)
    style.fontWeight = String(widget.style.fontWeight)
    style.borderRadius = px(widget.style.borderRadius * zoom)
    style.padding = `0 ${px(12 * zoom)}`
  }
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
