<script setup lang="ts">
import { onMounted, onScopeDispose, ref } from 'vue'
import { request } from '../editorRpc'

const props = defineProps<{ scene: number; save: () => Promise<boolean> }>()
const emit = defineEmits<{ close: [] }>()
type Job = { state: 'idle' | 'running' | 'done' | 'failed'; runtime?: boolean; kind?: string;
  percent?: number; detail?: string; error?: string; path?: string }
const job = ref<Job>({ state: 'idle' })
const kind = ref('game')
const logs = ref(false)
const saving = ref(false)
const problem = ref('')
let token = ''
let closed = false
let timer: number | undefined
async function load(start = false) {
  problem.value = ''
  try {
    if (!token) token = await request<string>('editor.session', { scene: props.scene })
    if (!token) throw Error('请重新打开存档')
    if (closed) return
    if (start && kind.value !== 'logs') {
      saving.value = true
      if (!await props.save()) throw Error('保存失败，请先检查当前场景、界面和蓝图。')
    }
    if (closed) return
    job.value = await request<Job>('editor.package', { action: start ? 'start' : 'status',
      kind: kind.value, logs: logs.value, session: token })
    if (!closed && job.value.state === 'running') timer = window.setTimeout(() => load(), 700)
  } catch (e) { problem.value = e instanceof Error ? e.message : String(e) }
  finally { saving.value = false }
}
onMounted(() => void load())
onScopeDispose(() => { closed = true; clearTimeout(timer) })
</script>

<template>
  <aside class="pack" aria-label="打包与导出" @keydown.stop @pointerdown.stop>
    <header><strong>打包与导出</strong><button class="btn" @click="emit('close')">关闭</button></header>
    <fieldset :disabled="saving || job.state === 'running'">
      <label><input v-model="kind" type="radio" value="game" /> 可运行游戏</label>
      <label><input v-model="kind" type="radio" value="assets" /> 全部资产</label>
      <label><input v-model="kind" type="radio" value="logs" /> 操作日志</label>
      <label v-if="kind !== 'logs'"><input v-model="logs" type="checkbox" /> 附带操作日志（可能含用户和对象信息）</label>
    </fieldset>
    <p v-if="kind === 'game' && job.runtime === false">未安装 Player Runtime。将运行时放在引擎的 PlayerRuntime 目录，或配置 CORONA_PLAYER_RUNTIME。</p>
    <p>{{ kind === 'logs' ? '导出 operations.jsonl' : '自动保存后打包' }}，ZIP 位于当前存档的 exports 目录，不包含助手对话。</p>
    <progress v-if="job.state !== 'idle'" max="100" :value="job.percent"></progress>
    <p role="status">{{ saving ? '正在保存…' : job.detail }} {{ job.state === 'running' ? job.percent + '%' : '' }}</p>
    <p v-if="job.path" class="path">{{ job.path }}</p>
    <p v-if="problem || job.error" role="alert">{{ problem || job.error }}</p>
    <button v-if="problem" class="btn" @click="load()">刷新状态</button>
    <button class="btn btn--primary" :disabled="!job.runtime && kind === 'game' || saving || job.state === 'running'"
      @click="load(true)">开始导出</button>
  </aside>
</template>

<style scoped>
.pack { position:fixed; top:48px; right:14px; padding:16px; width:min(350px,90vw); max-height:80vh; overflow:auto;
  background:var(--c-panel); border:1px solid var(--c-line-control); border-radius:9px; box-shadow:0 10px 36px #0006;
  z-index:38; color:var(--c-text); font-size:13px; line-height:1.6 }
header { display:flex; justify-content:space-between; align-items:center }
fieldset { border:none; padding:10px 0; display:grid; gap:8px }
progress { width:100% }
p { overflow-wrap:anywhere; color:var(--c-text-dim) }
.path { color:inherit; user-select:text }
[role=alert] { color:#ec9a71 }
</style>
