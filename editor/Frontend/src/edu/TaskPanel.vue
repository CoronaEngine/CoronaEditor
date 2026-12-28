<script setup lang="ts">
import { computed, onScopeDispose, ref, watch } from 'vue'
import { useAgentTasks } from '../core/agentTasks'
import { createId } from '../blueprint/ids'
import { corona } from '../corona'
import { onEdit } from '../core/operations'
import { useEditorContext } from '../core/context'
import type { Progress } from './progress'
import { completed, course, lessons, type Lesson } from './lessons'

const props = defineProps<{ progress?: Progress; open: boolean; locate: (lesson: Lesson) => Promise<string> }>()
const emit = defineEmits<{ close: []; ask: []; clearTarget: [] }>()
const context = useEditorContext()
const runTask = useAgentTasks()
const demonstrating = ref(false)
const done = ref(new Set<number>())
const step = ref(0)
const history = ref(false)
const expanded = ref(false)
const idle = ref(false)
const feedback = ref('')
const lesson = computed(() => lessons[step.value])
const labels = { scene: '场景', blueprint: '蓝图', ui: '界面' }

function select(index: number) {
  emit('clearTarget')
  step.value = index
  history.value = false
  expanded.value = false
  feedback.value = ''
}

function finishedIds() {
  return lessons.filter((_, i) => done.value.has(i)).map(item => item.id)
}

let owner: string | undefined
watch(() => props.progress, progress => {
  if (!progress) return
  if (owner && owner !== progress.owner) done.value.clear()
  owner = progress.owner
  lessons.forEach((item, i) => { if (progress.completed.includes(item.id)) done.value.add(i) })
  progress.save(finishedIds())
  const next = lessons.findIndex((_, i) => !done.value.has(i))
  select(next < 0 ? lessons.length - 1 : next)
}, { immediate: true })

defineExpose({
  locate,
  snapshot: () => ({
    courseId: course.id, version: course.version, lessonId: lesson.value.id,
    title: lesson.value.title, hint: lesson.value.hint, completed: finishedIds(), total: lessons.length,
  }),
})

async function demonstrate() {
  const { actor, sceneId, projectEpoch } = context.value
  const current = lesson.value
  if (demonstrating.value || !actor || sceneId === null || current.value === undefined) return
  demonstrating.value = true
  try {
    const info = await corona.actorInfo(sceneId, actor.id)
    if (!props.open || current !== lesson.value || context.value.actor?.guid !== actor.guid) return
    const expected = info.transform.position?.[0]
    if (expected === undefined || info.guid !== actor.guid) throw Error('物体已变化，请重新选择。')
    if (expected === current.value) {
      feedback.value = '当前值已符合要求。请亲自修改一次位置 X 来完成练习。'
      return
    }
    const result = await runTask({ id: createId('edu'), projectEpoch, sceneId, commands: [{
      kind: 'actor.set', actor: actor.id, guid: actor.guid, property: 'transform.position.0',
      expected, value: current.value,
    }] })
    if (current === lesson.value) feedback.value = result.status === 'applied'
      ? '演示完成。按 Ctrl+Z 撤销后，亲自修改位置 X。' : result.message
  } catch (error) {
    feedback.value = error instanceof Error ? error.message : '读取物体失败'
  } finally {
    demonstrating.value = false
  }
}

async function locate() {
  const current = step.value
  const message = await props.locate(lesson.value)
  if (current === step.value) feedback.value = message
}

watch(() => [step.value, props.open, history.value, context.value.playing, done.value.has(step.value)],
  (_, __, cleanup) => {
    idle.value = false
    if (!props.open || history.value || context.value.playing || done.value.has(step.value)) return
    const timer = window.setTimeout(() => { idle.value = true }, course.hintDelaySeconds * 1000)
    cleanup(() => window.clearTimeout(timer))
  }, { immediate: true })

onScopeDispose(onEdit(edit => {
  if (props.open && edit.action === 'property.undo' && edit.target.objectId === context.value.actor?.id &&
      edit.target.property === 'transform.position.0' && lesson.value.requiresActor && !done.value.has(step.value)) {
    feedback.value = '已撤销。现在请亲自修改位置 X。'
  }
  if (!props.open || done.value.has(step.value) || !completed(lesson.value, edit, context.value)) return
  done.value.add(step.value)
  props.progress?.save(finishedIds())
  const title = lesson.value.title
  const next = lessons.findIndex((_, index) => !done.value.has(index))
  if (next !== -1) select(next)
  else emit('clearTarget')
  feedback.value = '已完成「' + title + '」'
}))
</script>

<template>
  <aside v-show="open" class="lessons" aria-label="教学任务">
    <header>
      <strong>{{ course.title }}</strong>
      <button class="link" @click="history = !history">{{ history ? '返回任务' : '任务记录' }}</button>
      <button class="link close" aria-label="关闭教学" @click="emit('close')">×</button>
    </header>
    <div class="progress">
      <span v-for="(item, i) in lessons" :key="item.id" :class="{ done: done.has(i), active: i === step }"></span>
      <small>{{ done.size }} / {{ lessons.length }}</small>
    </div>
    <div v-if="history" class="list">
      <button v-for="(item, index) in lessons" :key="item.id" :class="{ current: index === step }" @click="select(index)">
        <span>{{ done.has(index) ? '✓' : index + 1 }}</span>{{ item.title }}<small>{{ labels[item.mode] }}</small>
      </button>
    </div>
    <section v-else>
      <small>{{ labels[lesson.mode] }} · 第 {{ step + 1 }} 步</small>
      <h3>{{ lesson.title }}</h3>
      <p>{{ lesson.hint }}</p>
      <p v-if="expanded || idle" class="tip">{{ lesson.detail }}</p>
      <p v-if="feedback" role="status" class="feedback">{{ feedback }}</p>
      <p v-if="done.size === lessons.length" class="complete">全部任务已完成，可从任务记录回顾操作。</p>
      <button v-if="idle || expanded" class="link" @click="emit('ask')">询问教学助手</button>
      <footer>
        <button class="link" @click="expanded = !(expanded || idle); idle = false">{{ expanded || idle ? '收起提示' : '查看提示' }}</button>
        <button v-if="done.has(step) && done.size < lessons.length" class="btn" @click="select(lessons.findIndex((_, i) => !done.has(i)))">继续学习</button>
        <button v-if="lesson.requiresActor && context.actor && !done.has(step)" class="link"
          data-action="demo-lesson" :disabled="demonstrating" @click="demonstrate">演示修改</button>
        <button class="btn btn--primary" data-action="locate-lesson" @click="locate">定位操作</button>
      </footer>
    </section>
  </aside>
</template>

<style scoped>
.lessons {
  position: fixed; z-index: 20; bottom: calc(var(--h-status) + 14px);
  right: clamp(12px, calc(50vw - 155px), 312px);
  width: min(310px, 94vw); max-height: 65vh; overflow: auto;
  color: var(--c-text); background: var(--c-panel); border: 1px solid var(--c-line-control);
  border-radius: 7px; box-shadow: 0 8px 32px #0006; font-size: 12px;
}
header, footer, .progress, .list button { display: flex; align-items: center; gap: 8px; }
header { padding: 9px 13px 3px 16px; }
header strong, footer .link { margin-right: auto; }
.link, .list button { background: transparent; border: none; cursor: pointer; color: var(--c-text-dim); padding: 4px; }
.link:hover { color: white; text-decoration: underline; }
.close { font-size: 17px; line-height: 1; }
.progress { gap: 4px; padding: 4px 16px 12px; border-bottom: 1px solid var(--c-line); }
.progress span { height: 4px; flex: 1; border-radius: 2px; background: var(--c-line-control); }
.progress .active { background: var(--c-accent); }
.progress .done { background: var(--c-ok); }
small { font-size: 11px; margin-left: 5px; color: var(--c-text-muted); }
section { padding: 14px 16px; }
section small { margin: 0; color: var(--c-warn); }
h3 { margin: 5px 0; font-size: 15px; }
p { color: var(--c-text-dim); line-height: 1.65; }
.tip { background: var(--c-sunken); border-left: 2px solid var(--c-accent); padding: 8px; margin-top: 10px; }
.feedback, .complete { color: var(--c-ok); margin-top: 9px; }
footer { margin-top: 13px; }
.list { padding: 6px; }
.list button { width: 100%; text-align: left; padding: 9px; border-radius: 4px; }
.list span { color: var(--c-ok); width: 18px; }
.list button:hover, .current { background: var(--c-selected) !important; }
.list small { margin-left: auto; }
</style>
