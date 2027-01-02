<script setup lang="ts">
import { computed, nextTick, onMounted, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { request } from '../editorRpc'
import { useEditorContext } from '../core/context'
import { useAgentContext } from '../core/agentContext'
import { useAgentTasks, type AgentTask } from '../core/agentTasks'
import { address, assist, builtin, modelAgent, historyAnswer, type Conversation, type ModelConfig } from '../core/assistant'
import { mcpOnline, mcpState, recordEdit } from '../core/operations'
import ModelSettings from './ModelSettings.vue'
import { createId } from '../blueprint/ids'

const props = defineProps<{ scene: number; hint: string; fault: string; initial: string }>()
const emit = defineEmits<{ close: []; locate: []; focusNode: [id: string] }>()
const ctx = useEditorContext()
const read = useAgentContext()
const run = useAgentTasks()
const agent = ref(builtin)
const input = ref(props.initial)
const model = ref('')
const settings = ref(false)
function configured(config: ModelConfig) {
  data.value = { ...data.value, modelConfig: config }
  model.value = config.model
  settings.value = false
  agent.value = modelAgent
  manage.value = false
  search.value = code.value = ''
  feedback.value = config.error || (config.saved ? '模型配置已保存' : '已恢复默认配置')
}
const usingModel = computed(() => agent.value === modelAgent)
const progress = computed(() => {
  const tool = data.value.running?.tool
  return tool ? { selection: '已读取当前选择', history: '已读取操作记录', lesson: '已读取教学与错误' }[tool] : '正在请求模型'
})
const search = ref('')
const manage = ref(false)
const name = ref('')
const code = ref('')
const busy = ref(false)
const feedback = ref('')
const thread = ref<HTMLElement>()
const data = shallowRef<Conversation>({ messages: [], agents: [builtin], presence: {}, revision: -1, summary: {}, mcp: false })
const messages = computed(() => data.value.messages.filter(m => m.agent === agent.value &&
  m.text.toLocaleLowerCase().includes(search.value.toLocaleLowerCase())))
const problem = computed(() => ctx.value.blueprint?.diagnostics.find(d => d.severity === 'error') ?? ctx.value.blueprint?.diagnostics[0])
const external = computed(() => !!data.value.presence[agent.value])
const proposal = shallowRef<{ message: string; task: AgentTask }>()
const status = computed(() => usingModel.value ? '内置模型' : external.value && !mcpOnline.value ? 'MCP 已关闭' : data.value.presence[agent.value] === 'online' ? '已连接' :
  external.value ? '等待连接' : agent.value === builtin ? '离线规则' : '未配对')
let session = ''
let closed = false
let poll: number | undefined

function select(value: string) {
  agent.value = value
  search.value = feedback.value = code.value = ''
  manage.value = false
  input.value = ''
}
watch(() => [messages.value.length, agent.value], async () => {
  await nextTick()
  if (thread.value) thread.value.scrollTop = thread.value.scrollHeight
})

async function change(action: string, params: Record<string, unknown> = {}) {
  const state = await request<Conversation>('editor.chat', { session, agent: agent.value, action, ...params })
  if (closed || state.revision < data.value.revision) return
  data.value = { ...data.value, ...state, key: undefined }
  if (!state.agents.includes(agent.value)) select(builtin)
  return state
}
async function guard(action: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  feedback.value = ''
  try { await action() }
  catch (e) { feedback.value = e instanceof Error ? e.message : String(e) }
  finally { busy.value = false }
}
async function refresh() {
  session = await request<string>('editor.session', { scene: props.scene })
  if (!session) throw Error('请先打开存档')
  if (closed) return
  const state = await change('read')
  model.value = state?.modelConfig?.model || ''
}
onMounted(() => {
  void guard(refresh)
  poll = window.setInterval(async () => {
    if (!session || settings.value || busy.value || document.hidden || (!mcpOnline.value && !data.value.running)) return
    try { await change('read', { revision: data.value.revision }) }
    catch { feedback.value = '连接中断，请重新打开助手。' }
  }, 1500)
})
onScopeDispose(() => { closed = true; clearInterval(poll) })

async function pair() {
  const value = name.value.trim() || agent.value
  const result = await change('pair', { agent: value })
  if (!result) return
  select(value)
  name.value = ''
  manage.value = true
  code.value = result.key || ''
}
async function send() {
  const to = address(input.value, agent.value, data.value.agents)
  const remote = !!data.value.presence[to.agent]
  const localModel = to.agent === modelAgent
  if ((remote || localModel) && to.agent !== agent.value) {
    select(to.agent)
    input.value = to.text
    feedback.value = '已切换接收方，请确认上下文后发送。'
    return
  }
  if (remote && !mcpOnline.value) throw Error('请先在顶部工具栏开启 MCP')
  const state = ctx.value
  const snapshot = read()
  if (!snapshot || state.sceneId !== props.scene) throw Error('存档已切换')
  if (localModel) {
    if (!model.value.trim()) throw Error('请输入模型名称')
    if (data.value.running) throw Error('请等待当前任务完成或取消')
  }
  const plan = remote || localModel ? undefined : assist(to.text, state, props.hint, props.fault)
  if (plan && /谁|历史|操作记录|刚才/.test(to.text)) {
    plan.answer = historyAnswer(await recordEdit.recent(), /全部/.test(to.text) ? undefined : state.actor?.id)
    delete plan.command
  }
  if (closed) return
  const result = await change('send', { ...to, answer: plan?.answer, model: localModel ? model.value.trim() : undefined,
    context: remote || localModel ? { ...snapshot, teaching: props.hint, recentError: props.fault.slice(0, 512) } : undefined })
  if (!result) return
  select(to.agent)
  if (plan?.command) proposal.value = { message: result.messages.at(-1)!.id,
    task: { id: createId('assistant'), sceneId: props.scene, projectEpoch: state.projectEpoch, commands: [plan.command] } }
}
async function apply(item: NonNullable<typeof proposal.value>) {
  const result = await run(item.task)
  feedback.value = result.status === 'applied' ? '修改已应用，可使用撤销恢复。' : result.message
  if (item === proposal.value) proposal.value = undefined
  else if (result.status !== 'busy') await change('dismiss', { agent: modelAgent, id: item.message })
}
</script>

<template>
  <aside class="desk" aria-label="协作助手" @keydown.stop @pointerdown.stop>
    <ModelSettings v-if="settings && data.modelConfig" :initial="data.modelConfig" :session="session"
      @close="settings = false" @saved="configured" />
    <template v-else>
    <header><strong>协作助手</strong>
      <button class="btn" :disabled="busy || !data.modelConfig" @click="settings = true">模型配置</button><button class="close" aria-label="关闭助手" @click="emit('close')">×</button></header>
    <div class="row">
      <select aria-label="接收方" :value="agent" :disabled="busy" @change="select(($event.target as HTMLSelectElement).value)">
        <option v-for="a in data.agents" :key="a" :value="a">@{{ a }}</option>
      </select>
      <small>{{ status }}</small><button class="btn" @click="manage = !manage; code = ''">＋ Agent</button>
    </div>
    <section v-if="usingModel" class="note">
      <div class="row"><span>{{ data.modelConfig?.host }}</span>
        <input v-model="model" aria-label="模型名称" placeholder="输入模型名称" maxlength="256" :disabled="!!data.running" /></div>
      <small>发送后模型可读取本对话、选中项、诊断、教学和近期操作。修改需预览确认。</small>
      <p v-if="data.modelConfig?.error">{{ data.modelConfig.error }}</p>
    </section>
    <section v-if="manage" class="note">
      <p v-if="!mcpOnline">{{ mcpState?.error || '使用外部助手前，请在顶部工具栏开启 MCP。' }}</p>
      <p v-else>MCP · {{ mcpState?.url || 'stdio' }}</p>
      <p>输入新名称添加 Agent，留空可为当前助手重新配对。旧配对码会失效。新连接可读取该名称下的待办、摘要和近期对话。</p>
      <div class="row"><input v-model="name" placeholder="Agent 名称" maxlength="32" />
        <button class="btn" :disabled="busy || !session || !mcpOnline || (usingModel && !name.trim())" @click="guard(pair)">获取配对码</button></div>
      <template v-if="code"><small>仅显示一次，请安全交给对应的 MCP 客户端。</small>
        <input aria-label="配对码" readonly :value="code" @click="($event.target as HTMLInputElement).select()" />
        <p>使用 edit_status 获取 session，再调用 assistant_inbox 收取任务，assistant_reply 回复。</p>
      </template>
      <button v-if="external || (agent !== builtin && !usingModel)" class="btn" :disabled="busy"
        @click="guard(async () => { await change('remove'); select(builtin) })">断开并取消待回复任务</button>
    </section>
    <div class="row"><input v-model="search" placeholder="搜索当前对话" aria-label="搜索当前对话" />
      <button class="btn" :disabled="busy || !messages.length" @click="guard(async () => { await change('compact') })">压缩上下文</button>
    </div>
    <details v-if="data.summary[agent]" class="note"><summary>上下文摘要 · 原文可搜索</summary>{{ data.summary[agent].text }}</details>
    <section v-if="problem || fault" class="note warning">
      {{ problem?.message || fault }}
      <button v-if="problem?.nodeId" class="btn" @click="emit('focusNode', problem.nodeId)">定位节点</button>
      <button class="btn" @click="input = '诊断错误'">询问原因</button>
    </section>
    <div ref="thread" class="thread" aria-live="polite">
      <p v-if="!messages.length">{{ search ? '没有匹配的记录' : external ? '向配对的 Agent 发送第一条任务。' : hint }}</p>
      <article v-for="m in messages" :key="m.id" :class="m.role">
        <small>{{ m.role === 'user' ? '我' : m.agent }} · {{ new Date(m.time).toLocaleString() }}</small>
        <p>{{ m.text }}</p>
        <button v-if="m.status === 'pending'" :disabled="busy" class="btn"
          @click="guard(async () => { await change('cancel', { id: m.id }) })">{{ m.id === data.running?.id ? progress : '等待回复' }} · 取消请求</button>
        <small v-if="m.status === 'failed'">请求失败</small>
        <small v-if="m.status === 'cancelled'">已取消</small>
        <button v-if="m.id === proposal?.message" :disabled="busy" class="btn btn--primary" @click="guard(() => apply(proposal!))">预览修改</button>
        <button v-if="m.id === data.suggestion?.message" :disabled="busy" class="btn btn--primary"
          @click="guard(() => apply(data.suggestion!))">预览 {{ data.suggestion.task.commands.length }} 项修改</button>
      </article>
    </div>
    <div v-if="!external && agent === builtin" class="row">
      <button class="btn" @click="emit('locate')">定位教学</button>
      <button class="btn" @click="input = '谁修改了当前对象'">谁修改了</button>
      <button class="btn" @click="input = '下一步'">下一步</button>
    </div>
    <small v-if="external">发送时共享当前选中项、诊断、教学任务和近期操作摘要。取消请求不会撤销已执行的修改。</small>
    <p v-if="feedback" role="status">{{ feedback }}</p>
    <textarea v-model="input" rows="3" maxlength="4000" placeholder="@名称 分配任务，或输入「位置 X=1」"
      @keydown.enter.exact.prevent="!$event.isComposing && input.trim() && session && guard(send)"></textarea>
    <div class="row"><small>Enter 发送 · Shift + Enter 换行</small>
      <button v-if="!session" class="btn" @click="guard(refresh)">重试</button>
      <button class="btn btn--primary" :disabled="!session || busy || !input.trim() || (usingModel && !!data.running)" @click="guard(send)">发送</button>
    </div>
    </template>
  </aside>
</template>

<style scoped>
.desk { position:fixed; z-index:38; right:14px; top:48px; bottom:36px; width:min(365px,92vw); display:flex; flex-direction:column; gap:10px; padding:14px; overflow:auto; color:var(--c-text); background:var(--c-panel); border:1px solid var(--c-line-control); border-radius:9px; box-shadow:0 10px 36px #0006; font-size:12px }
.row,header { display:flex; align-items:center; gap:8px; justify-content:space-between }
input,textarea,select { background:var(--c-bg,#16191f); border:1px solid var(--c-line-control); border-radius:5px; min-width:0; padding:7px; color:inherit; font:inherit; flex:1 }
.note input { width:100%; box-sizing:border-box }
textarea { flex:none; resize:vertical }
.thread { flex:1; overflow:auto; min-height:100px }
article,.note { padding:10px; border-radius:7px; background:#8088991a; overflow-wrap:anywhere }
article { margin:0 20px 10px 0 }
article.user { margin:0 0 10px 20px; background:#4087ed26 }
p,details { margin:5px 0; white-space:pre-wrap; overflow-wrap:anywhere; line-height:1.6 }
small { color:var(--c-text-dim) }
.warning { border-left:3px solid #dda453 }
.close { background:none; color:inherit; border:0; font-size:20px; cursor:pointer }
</style>
