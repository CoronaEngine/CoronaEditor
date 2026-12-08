<script setup lang="ts">
import { computed, ref } from 'vue'
import type { CompiledScript } from '../blueprint/compiler/types'

const props = defineProps<{
  compiled: CompiledScript
  title: string
  stale?: boolean
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'focus-node', nodeId: string): void
}>()

const copied = ref(false)

const codeLines = computed(() => props.compiled.source.replace(/\n$/, '').split('\n'))
const errorCount = computed(
  () => props.compiled.diagnostics.filter((diagnostic) => diagnostic.severity === 'error').length,
)
const warningCount = computed(
  () => props.compiled.diagnostics.filter((diagnostic) => diagnostic.severity === 'warning').length,
)
const summary = computed(() => {
  if (errorCount.value > 0) return `${errorCount.value} 个错误`
  if (warningCount.value > 0) return `${warningCount.value} 个警告`
  return '编译通过'
})

async function copySource(): Promise<void> {
  try {
    await navigator.clipboard.writeText(props.compiled.source)
  } catch {
    // 剪贴板不可用时退回到选中文本，至少让用户能手动复制。
    const area = window.document.createElement('textarea')
    area.value = props.compiled.source
    window.document.body.appendChild(area)
    area.select()
    window.document.execCommand('copy')
    area.remove()
  }
  copied.value = true
  window.setTimeout(() => {
    copied.value = false
  }, 1500)
}

function downloadSource(): void {
  const blob = new Blob([props.compiled.source], { type: 'text/x-python;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = window.document.createElement('a')
  anchor.href = url
  anchor.download = `${props.title || 'blueprint'}.py`
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
</script>

<template>
  <section class="bp-code">
    <header class="bp-code__head">
      <span class="bp-code__title">生成的 Python · {{ title }}</span>
      <span class="hint">
        {{ codeLines.length }} 行 · {{ compiled.handlerCount }} 个处理函数 · {{ summary }}
      </span>
      <span v-if="stale" class="bp-code__stale">已过期</span>
      <span class="bp-code__spacer"></span>
      <button class="btn btn--small" @click="copySource">{{ copied ? '已复制' : '复制' }}</button>
      <button class="btn btn--small" @click="downloadSource">下载 .py</button>
      <button class="btn btn--small" @click="emit('close')">关闭</button>
    </header>

    <div class="bp-code__body">
      <div class="bp-code__lines">
        <ol>
          <li v-for="(line, index) in codeLines" :key="index">
            <code>{{ line || ' ' }}</code>
          </li>
        </ol>
      </div>

      <aside class="bp-code__issues">
        <div class="section__title">编译诊断</div>
        <p v-if="compiled.diagnostics.length === 0" class="hint">没有发现问题</p>
        <button
          v-for="(diagnostic, index) in compiled.diagnostics"
          :key="index"
          class="issue"
          :class="`issue--${diagnostic.severity}`"
          :disabled="!diagnostic.nodeId"
          :title="diagnostic.nodeId ? '在画布上定位该节点' : ''"
          @click="diagnostic.nodeId && emit('focus-node', diagnostic.nodeId)"
        >
          <span class="issue__level">{{ diagnostic.severity === 'error' ? '错误' : '警告' }}</span>
          {{ diagnostic.message }}
        </button>
      </aside>
    </div>
  </section>
</template>
