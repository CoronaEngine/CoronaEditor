<script setup lang="ts">
import { computed, onScopeDispose, ref } from 'vue'
import { request } from '../editorRpc'
import { modelAgent, type ModelConfig } from '../core/assistant'

const props = defineProps<{ initial: ModelConfig; session: string }>()
const emit = defineEmits<{ close: []; saved: [config: ModelConfig] }>()
const endpoint = ref(props.initial.endpoint || '')
const model = ref(props.initial.model)
const apiKey = ref('')
const remove = ref(false)
const busy = ref('')
const message = ref(props.initial.error || '')
const ok = ref(false)
const confirmReset = ref(false)
const existing = computed(() => props.initial.keySource && props.initial.keySource !== 'none')
const changed = computed(() => endpoint.value.trim() !== props.initial.endpoint)
const keepKey = computed(() => existing.value && !changed.value && !remove.value && !apiKey.value.trim())
const valid = computed(() => !!endpoint.value.trim() && !!model.value.trim() && !busy.value)
const source = { saved: '已在本机加密保存', env: '来自环境变量', session: '仅当前进程有效', none: '未配置' }
let closed = false
onScopeDispose(() => { closed = true })

function rpc<T>(operation: string, payload: Record<string, unknown> = {}) {
  return request<T>('editor.chat', { session: props.session, agent: modelAgent, action: 'modelSettings', operation, ...payload })
}
async function perform(operation: 'test' | 'save' | 'reset') {
  if (busy.value) return
  busy.value = operation
  message.value = ''
  ok.value = false
  try {
    const draft = { endpoint: endpoint.value.trim(), model: model.value.trim(),
      apiKey: remove.value ? '' : apiKey.value.trim(), keepKey: keepKey.value }
    if (operation === 'test') {
      const { id } = await rpc<{ id: string }>('test', draft)
      while (!closed) {
        await new Promise(resolve => setTimeout(resolve, 400))
        if (closed) return
        const state = await rpc<{ pending?: boolean; message: string; ok: boolean }>('status', { id })
        if (state.pending) continue
        ok.value = state.ok
        message.value = state.message
        return
      }
    } else {
      const result = await rpc<ModelConfig>(operation, operation === 'reset' ? {} : draft)
      if (!closed) emit('saved', result)
    }
  } catch (e) {
    message.value = e instanceof Error ? e.message : String(e)
  } finally { busy.value = '' }
}
</script>

<template>
  <section class="settings" aria-label="模型配置">
    <header><button class="btn" :disabled="busy === 'save' || busy === 'reset'" @click="emit('close')">‹ 返回</button>
      <strong>模型配置</strong><small>Corona.AI</small></header>
    <form @submit.prevent="valid && perform('save')" @input="message = ''; confirmReset = false">
      <fieldset :disabled="!!busy">
        <legend>OpenAI 兼容服务</legend>
        <label>服务地址 · Base URL
          <input v-model="endpoint" type="url" required maxlength="2048" spellcheck="false"
            placeholder="https://api.openai.com/v1" />
        </label>
        <small>支持基础地址或完整的 /chat/completions 地址。远程服务需使用 HTTPS。</small>
        <div class="presets">
          <button type="button" class="btn" @click="endpoint = 'https://api.openai.com/v1'; message = ''">OpenAI</button>
          <button type="button" class="btn" @click="endpoint = 'http://127.0.0.1:11434/v1'; message = ''">本机 Ollama</button>
        </div>
        <label>模型名称 · Model ID
          <input v-model="model" required maxlength="256" spellcheck="false" placeholder="填写服务提供的模型 ID" />
        </label>
        <label>API Key（可选）
          <input v-model="apiKey" type="password" :disabled="remove" autocomplete="new-password" maxlength="4096"
            :placeholder="keepKey ? '留空保留现有密钥' : '无需认证可留空'" />
        </label>
        <template v-if="existing && !changed">
          <small>当前密钥{{ source[initial.keySource] }}</small>
          <label class="check"><input v-model="remove" type="checkbox" @change="apiKey = ''" />不使用密钥</label>
        </template>
        <small v-if="existing && changed" class="warn">地址已更改，旧密钥不会随请求发送。需要认证时请重新填写。</small>
        <small>{{ initial.persistentKey ? '新密钥由 Windows 加密保存。' : '新密钥仅本次运行有效。' }}配置在本机各项目间共用。</small>
      </fieldset>
      <div class="actions">
        <button type="button" class="btn" :disabled="!valid" @click="perform('test')">{{ busy === 'test' ? '测试中…' : '测试连接' }}</button>
        <button class="btn btn--primary" :disabled="!valid">保存并使用</button>
      </div>
      <small>测试会发送一条简短请求，不包含项目数据，可能产生用量费用。</small>
      <p v-if="message" role="status" :class="{ warn: !ok }">{{ message }}</p>
    </form>
    <footer v-if="initial.saved">
      <button v-if="!confirmReset" class="btn" :disabled="!!busy" @click="confirmReset = true">恢复默认配置</button>
      <template v-else>
        <p>清除本机保存的配置和密钥，恢复环境变量或默认本机地址？</p>
        <button class="btn" :disabled="!!busy" @click="confirmReset = false">取消</button>
        <button class="btn" :disabled="!!busy" @click="perform('reset')">确认恢复</button>
      </template>
    </footer>
  </section>
</template>

<style scoped>
.settings, form, fieldset, label { display: flex; flex-direction: column; gap: 10px }
.settings { gap: 18px; line-height: 1.5 }
header, .actions, .presets, .check { display: flex; flex-direction: row; align-items: center; gap: 8px }
header strong { font-size: 14px; flex: 1 }
fieldset { border: 0; padding: 0; margin: 0; min-width: 0 }
legend { padding: 0 0 12px; color: var(--c-text-dim) }
label { gap: 5px }
input:not([type=checkbox]) { padding: 9px; border: 1px solid var(--c-line-control); background: var(--c-bg,#16191f); color: inherit; border-radius: 5px; font: inherit; min-width: 0 }
small { color: var(--c-text-dim); font-size: 11px }
.actions button { flex: 1 }
.warn { color: #efab69 }
footer { border-top: 1px solid var(--c-line-control); padding-top: 12px }
p { margin: 0 0 6px; overflow-wrap: anywhere }
</style>
