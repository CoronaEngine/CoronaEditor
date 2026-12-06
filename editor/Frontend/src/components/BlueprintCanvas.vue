<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import * as Blockly from 'blockly/core'
import { refreshSceneFields, registerBlueprintBlocks } from '../blueprint/blocks'
import { defineBlueprintTheme } from '../blueprint/theme'
import { blueprintToolbox } from '../blueprint/toolbox'

const props = defineProps<{ blocks: Record<string, unknown> }>()
const emit = defineEmits<{ (e: 'change', blocks: Record<string, unknown>): void }>()

const host = ref<HTMLDivElement | null>(null)

let workspace: Blockly.WorkspaceSvg | null = null
let resizeObserver: ResizeObserver | null = null
let emitTimer: number | null = null
// 载入文档本身会产生 create 事件，不能当成用户编辑触发自动保存。
let suppressChanges = true

const SAVE_DELAY = 600

function serialize(): Record<string, unknown> {
  if (!workspace) return props.blocks ?? { blocks: [] }
  return Blockly.serialization.workspaces.save(workspace) as Record<string, unknown>
}

function scheduleEmit(): void {
  if (emitTimer !== null) window.clearTimeout(emitTimer)
  emitTimer = window.setTimeout(() => {
    emitTimer = null
    emit('change', serialize())
  }, SAVE_DELAY)
}

function mediaPath(): string {
  // 页面由 file:// 加载（CEF），媒体资源随构建复制到 dist/blockly/media。
  try {
    return new URL('./blockly/media/', document.baseURI).href
  } catch {
    return './blockly/media/'
  }
}

onMounted(() => {
  if (!host.value) return
  // 工具箱里的分类依赖积木注册，必须先注册再 inject。
  registerBlueprintBlocks()
  workspace = Blockly.inject(host.value, {
    toolbox: blueprintToolbox,
    theme: defineBlueprintTheme(),
    renderer: 'zelos',
    media: mediaPath(),
    sounds: false,
    trashcan: true,
    grid: { spacing: 24, length: 3, colour: '#2b2f36', snap: true },
    zoom: { controls: true, wheel: true, startScale: 0.9, maxScale: 2, minScale: 0.25, scaleSpeed: 1.15 },
    move: { scrollbars: true, drag: true, wheel: true },
  })

  suppressChanges = true
  try {
    Blockly.serialization.workspaces.load(props.blocks ?? {}, workspace)
  } catch {
    // 文档损坏时保留空画布；面板已有结构检查提示，这里不阻塞。
  }
  suppressChanges = false

  workspace.addChangeListener((event: Blockly.Events.Abstract) => {
    if (suppressChanges || event.isUiEvent) return
    scheduleEmit()
  })

  resizeObserver = new ResizeObserver(() => {
    if (workspace) Blockly.svgResize(workspace)
  })
  resizeObserver.observe(host.value)
})

onBeforeUnmount(() => {
  // 只丢弃待触发的 debounce；面板在切换文档前会主动 serialize() 取走最新内容，
  // 这里再 emit 反而会把旧文档的内容写进刚选中的新文档。
  if (emitTimer !== null) {
    window.clearTimeout(emitTimer)
    emitTimer = null
  }
  resizeObserver?.disconnect()
  resizeObserver = null
  workspace?.dispose()
  workspace = null
})

defineExpose({
  serialize,
  refreshFields(): void {
    if (workspace) refreshSceneFields(workspace)
  },
  resize(): void {
    if (workspace) Blockly.svgResize(workspace)
  },
})
</script>

<template>
  <div ref="host" class="blockly-host"></div>
</template>
