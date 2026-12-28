<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { Choice, Conflict } from '../core/conflicts'

defineProps<{ conflict: Conflict }>()
const emit = defineEmits<{ (event: 'choose', choice: Choice): void }>()
const dialog = ref<HTMLDialogElement | null>(null)
onMounted(() => dialog.value?.showModal())
onBeforeUnmount(() => dialog.value?.close())

function display(value: unknown) {
  if (value === undefined) return '已删除'
  if (typeof value === 'string') return value || '（空文本）'
  return JSON.stringify(value, (_, field) => typeof field === 'bigint' ? String(field) : field)
}
</script>

<template>
  <dialog ref="dialog" aria-labelledby="conflict-title" @cancel.prevent="emit('choose', 'cancel')" @keydown.stop>
    <header>
      <span>{{ conflict.proposal ? '操作预览' : '编辑冲突' }}</span>
      <h2 id="conflict-title">{{ conflict.title }}</h2>
      <p>{{ conflict.subject }}</p>
    </header>
    <div v-if="!conflict.blocked" class="comparison">
      <table>
        <thead><tr><th>属性</th><th>{{ conflict.proposal ? '拟修改为' : '你的修改' }}</th><th>最新值</th></tr></thead>
        <tbody>
          <tr v-for="(field, index) in conflict.fields" :key="index">
            <td>{{ field.path.join(' › ') }}</td>
            <td>{{ display(field.after) }}</td>
            <td>{{ display(field.before) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <footer>
      <p>{{ conflict.cancelHint }}</p>
      <div class="actions">
        <button autofocus class="btn" @click="emit('choose', 'cancel')">{{ conflict.blocked ? '知道了' : '取消' }}</button>
        <button v-if="conflict.allowRemote" class="btn" @click="emit('choose', 'remote')">采用最新值</button>
        <button v-if="!conflict.blocked" class="btn btn--primary" @click="emit('choose', 'local')">{{ conflict.proposal ? '确认执行' : '保留我的修改' }}</button>
      </div>
    </footer>
  </dialog>
</template>

<style scoped>
dialog {
  color: var(--c-text);
  background: var(--c-panel);
  border: 1px solid var(--c-line-control);
  border-radius: 7px;
  padding: 0;
  width: min(620px, 94vw);
  box-shadow: 0 16px 56px #0008;
  font-size: 13px;
}
dialog::backdrop { background: #0008; }
header, footer { padding: 16px 20px; }
header span { color: var(--c-warn); font-weight: 600; }
h2 { font-size: 17px; margin: 5px 0; }
p { color: var(--c-text-dim); overflow-wrap: anywhere; }
.comparison { max-height: 42vh; overflow: auto; background: var(--c-sunken); }
table { width: 100%; table-layout: fixed; border-collapse: collapse; }
th, td { padding: 9px 18px; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
th { position: sticky; top: 0; color: var(--c-heading); background: var(--c-widget); }
td { white-space: pre-wrap; font-family: var(--font-mono); border-bottom: 1px solid var(--c-line-soft); }
td:nth-child(2) { background: var(--c-accent-soft); }
.actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; flex-wrap: wrap; }
.actions .btn { min-height: 28px; }
</style>
