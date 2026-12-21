<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { describeError } from '../ui/errors'
import { renderUi } from '../ui-editor/storage'
import type { UiDocument } from '../ui-editor/types'

const props = withDefaults(defineProps<{ document: UiDocument; active?: boolean }>(), {
  active: true,
})
const emit = defineEmits<{ (event: 'close'): void }>()

type PreviewState = 'playing' | 'won' | 'lost'

function collectSlots(document: UiDocument): Record<string, string> {
  const values: Record<string, string> = {}
  for (const screen of document.screens) {
    for (const widget of screen.widgets) {
      if (widget.type === 'text' && widget.bindSlot && !(widget.bindSlot in values)) {
        values[widget.bindSlot] = widget.text
      }
    }
  }
  return values
}

const html = ref('')
const loading = ref(false)
const error = ref<string | null>(null)
const frame = ref<HTMLIFrameElement | null>(null)
const uiMode = ref(false)
const gameState = ref<PreviewState>('playing')
const slots = ref<Record<string, string>>(collectSlots(props.document))
const slotNames = computed(() => Object.keys(slots.value))

let renderTimer: number | null = null
let generation = 0
let listening = false

function syncSlots(): void {
  const next: Record<string, string> = {}
  const seen = new Set<string>()
  for (const screen of props.document.screens) {
    for (const widget of screen.widgets) {
      if (widget.type === 'text' && widget.bindSlot && !seen.has(widget.bindSlot)) {
        seen.add(widget.bindSlot)
        next[widget.bindSlot] = Object.prototype.hasOwnProperty.call(
          slots.value, widget.bindSlot,
        )
          ? slots.value[widget.bindSlot]
          : widget.text
      }
    }
  }
  slots.value = next
}

async function render(): Promise<void> {
  const current = ++generation
  loading.value = true
  error.value = null
  try {
    const result = await renderUi(props.document, true)
    if (current !== generation) return
    html.value = result.html
  } catch (reason) {
    if (current !== generation) return
    error.value = describeError(reason)
  } finally {
    if (current === generation) loading.value = false
  }
}

function scheduleRender(): void {
  if (renderTimer !== null) window.clearTimeout(renderTimer)
  renderTimer = window.setTimeout(() => {
    renderTimer = null
    void render()
  }, 120)
}

function sendState(): void {
  const target = frame.value?.contentWindow
  if (!target) return
  target.postMessage({
    type: 'corona-ui-preview',
    ui: uiMode.value,
    state: gameState.value,
    hud: { ...slots.value },
  }, '*')
}

function onFrameLoad(): void {
  sendState()
}

function onUiChange(event: Event): void {
  uiMode.value = (event.target as HTMLInputElement).checked
  sendState()
}

function onStateChange(event: Event): void {
  const value = (event.target as HTMLSelectElement).value
  if (value !== 'playing' && value !== 'won' && value !== 'lost') return
  gameState.value = value
  sendState()
}

function onSlotChange(slot: string, event: Event): void {
  slots.value = { ...slots.value, [slot]: (event.target as HTMLInputElement).value }
  sendState()
}

function onMessage(event: MessageEvent): void {
  const expected = frame.value?.contentWindow
  if (event.source && expected && event.source !== expected) return
  const data = event.data as { type?: string; ui?: boolean; state?: string } | null
  if (!data || data.type !== 'corona-ui-preview-info') return
  if (typeof data.ui === 'boolean') uiMode.value = data.ui
  if (data.state === 'playing' || data.state === 'won' || data.state === 'lost') {
    gameState.value = data.state
  }
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.key === 'Escape') emit('close')
}

function syncListeners(): void {
  if (props.active && !listening) {
    window.addEventListener('message', onMessage)
    window.addEventListener('keydown', onKeyDown)
    listening = true
    return
  }
  if (!props.active && listening) {
    window.removeEventListener('message', onMessage)
    window.removeEventListener('keydown', onKeyDown)
    listening = false
  }
}

watch(() => props.active, syncListeners, { immediate: true })

watch(
  () => props.document,
  () => {
    syncSlots()
    scheduleRender()
  },
  { deep: true },
)

onMounted(() => {
  void render()
})

onBeforeUnmount(() => {
  if (renderTimer !== null) window.clearTimeout(renderTimer)
  renderTimer = null
  generation += 1
  listening = false
  window.removeEventListener('message', onMessage)
  window.removeEventListener('keydown', onKeyDown)
})
</script>

<template>
  <div class="ui-preview">
    <header class="ui-preview__bar">
      <span class="ui-preview__title">界面预览</span>
      <label class="ui-preview__check">
        <input type="checkbox" data-preview="ui" :checked="uiMode" @change="onUiChange">
        UI 模式
      </label>
      <label class="ui-preview__field">
        状态
        <select class="select" data-preview="state" :value="gameState" @change="onStateChange">
          <option value="playing">进行中</option>
          <option value="won">胜利</option>
          <option value="lost">失败</option>
        </select>
      </label>
      <span class="ui-preview__spacer"></span>
      <button type="button" class="btn btn--small" data-preview="close" @click="emit('close')">
        关闭
      </button>
    </header>
    <div v-if="slotNames.length" class="ui-preview__slots">
      <label v-for="slot in slotNames" :key="slot" class="ui-preview__slot">
        {{ slot }}
        <input
          class="input"
          :data-preview-slot="slot"
          :value="slots[slot]"
          @change="onSlotChange(slot, $event)"
        >
      </label>
    </div>
    <div class="ui-preview__stage">
      <p v-if="error" class="ui-preview__message ui-preview__message--error">{{ error }}</p>
      <p v-else-if="loading && !html" class="ui-preview__message">预览生成中…</p>
      <iframe
        v-if="html"
        ref="frame"
        class="ui-preview__frame"
        :srcdoc="html"
        title="界面预览"
        @load="onFrameLoad"
      ></iframe>
    </div>
  </div>
</template>
