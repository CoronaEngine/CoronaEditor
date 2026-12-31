<script setup lang="ts">
import type { PreparedDocument } from '../core/documentCommit'
import { registerSelection } from '../core/context'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useConflictResolver } from '../core/conflicts'
import { recordEdit } from '../core/operations'
import { differences, reconcile } from '../core/reconcile'
import UiCanvas from './UiCanvas.vue'
import UiInspector from './UiInspector.vue'
import UiPreview from './UiPreview.vue'
import { createSaveQueue } from '../blueprint/saveQueue'
import { describeError } from '../ui/errors'
import { catalog, installUiCatalog } from '../ui-editor/catalog'
import { createUiHistory } from '../ui-editor/history'
import {
  createDefaultDocument,
  createScreen,
  createWidget,
  duplicateWidget,
  findWidget,
  moveWidgetLayer,
  removeWidget,
  widgetLimitMessage,
} from '../ui-editor/document'
import { loadUi, saveUi } from '../ui-editor/storage'
import type {
  UiDocument,
  UiRect,
  UiSaveResult,
  UiScreen,
  UiWidget,
  UiWidgetType,
} from '../ui-editor/types'

const resolveConflict = useConflictResolver()
const props = defineProps<{
  projectOpen: boolean
  projectEpoch: number
  active: boolean
  disabled?: boolean
}>()

const emit = defineEmits<{ (event: 'dirty', dirty: boolean): void }>()

const widgetTypes = computed(() => Object.keys(catalog.value.widgets) as UiWidgetType[])

const doc = ref<UiDocument | null>(null)
const selectedScreenId = ref<string | null>(null)
const selectedWidgetId = ref<string | null>(null)
const loading = ref(false)
const saving = ref(false)
const error = ref<string | null>(null)
const unmanaged = ref(false)
const pageStale = ref(false)
const projectUrl = ref('')
const previewOpen = ref(false)
const savedSnapshot = ref<string | null>(null)
let version: { session?: string; revision?: string } = {}
let lastEdit = ''
let history = createUiHistory()
const historyTick = ref(0)
let loadGeneration = 0
let saveInFlight: Promise<boolean> | null = null
let listening = false
const saves = createSaveQueue()

const activeScreen = computed<UiScreen | null>(() => {
  const current = doc.value
  if (!current) return null
  return (
    current.screens.find((screen) => screen.id === selectedScreenId.value) ??
    current.screens[0] ??
    null
  )
})

const selectedWidget = computed<UiWidget | null>(
  () => activeScreen.value?.widgets.find((widget) => widget.id === selectedWidgetId.value) ?? null,
)

registerSelection('ui', () => {
  const screen = activeScreen.value
  if (!screen) return null
  return {
    screenId: screen.id, screenName: screen.name,
    widgetId: selectedWidget.value?.id ?? null,
    widgetName: selectedWidget.value?.name ?? null,
    text: selectedWidget.value && 'text' in selectedWidget.value ? selectedWidget.value.text : undefined,
  }
})

const layerWidgets = computed(() =>
  activeScreen.value ? [...activeScreen.value.widgets].reverse() : [],
)

const dirty = computed(
  () =>
    doc.value !== null &&
    savedSnapshot.value !== null &&
    JSON.stringify(doc.value) !== savedSnapshot.value,
)
const needsSave = computed(
  () => doc.value !== null && (dirty.value || pageStale.value || unmanaged.value),
)
const statusLabel = computed(() =>
  saving.value ? '保存中…' : dirty.value ? '未保存' : needsSave.value ? '待保存' : '已保存',
)

const canUndo = computed(() => historyTick.value >= 0 && history.canUndo)
const canRedo = computed(() => historyTick.value >= 0 && history.canRedo)

watch(dirty, (value) => emit('dirty', value), { immediate: true })

function normalizeSelection(): void {
  const current = doc.value
  if (!current) {
    selectedScreenId.value = null
    selectedWidgetId.value = null
    return
  }
  let screen = current.screens.find((item) => item.id === selectedScreenId.value)
  if (!screen) {
    screen = current.screens[0]
    selectedScreenId.value = screen?.id ?? null
  }
  if (!screen || !screen.widgets.some((widget) => widget.id === selectedWidgetId.value)) {
    selectedWidgetId.value = null
  }
}

function clearDocumentState(): void {
  doc.value = null
  savedSnapshot.value = null
  selectedScreenId.value = null
  selectedWidgetId.value = null
  previewOpen.value = false
  unmanaged.value = false
  pageStale.value = false
  projectUrl.value = ''
  history = createUiHistory()
  historyTick.value += 1
}

function clearAll(): void {
  loadGeneration += 1
  clearDocumentState()
  loading.value = false
  saving.value = false
  error.value = null
}

async function reload(external = false): Promise<void> {
  const original = version
  if (external && (dirty.value || saving.value || loading.value)) return
  const generation = ++loadGeneration
  if (!external) clearDocumentState()
  error.value = null
  loading.value = true
  try {
    const result = await loadUi()
    if (generation !== loadGeneration) return
    if (external && (dirty.value || saving.value || version !== original ||
        (result.revision && result.revision === version.revision))) return
    installUiCatalog(result.schema)
    const loaded = result.document ?? createDefaultDocument()
    doc.value = loaded
    version = { session: result.session, revision: result.revision }
    savedSnapshot.value = lastEdit = JSON.stringify(loaded)
    normalizeSelection()
    history.reset(loaded)
    historyTick.value += 1
    unmanaged.value = result.unmanaged
    pageStale.value = result.page_stale
    projectUrl.value = result.project_url
  } catch (reason) {
    if (generation !== loadGeneration) return
    error.value = describeError(reason)
  } finally {
    if (generation === loadGeneration) loading.value = false
  }
}

watch(
  () => [props.projectOpen, props.projectEpoch] as const,
  ([open]) => {
    if (open) void reload()
    else clearAll()
  },
  { immediate: true },
)

function journal(action: string) {
  if (!doc.value || !lastEdit) return
  const current = JSON.stringify(doc.value)
  const changes = differences(JSON.parse(lastEdit), JSON.parse(current))
  lastEdit = current
  recordEdit.group(changes.map(({ path, before, after }) => {
    const widget = path.indexOf('widgets')
    return { domain: 'ui', action, target: {
      documentId: path[0] === 'screens' ? path[1] : 'ui',
      objectId: widget >= 0 ? path[widget + 1] : undefined,
      property: path.join('.'),
    }, before, after }
  }))
}

function record(): void {
  if (!doc.value) return
  journal('draft.edit')
  history.push(doc.value)
  historyTick.value += 1
}

function selectScreen(id: string): void {
  if (!doc.value?.screens.some((screen) => screen.id === id)) return
  selectedScreenId.value = id
  selectedWidgetId.value = null
  error.value = null
}

function addWidget(type: UiWidgetType): void {
  const current = doc.value
  const screen = activeScreen.value
  if (!current || !screen) return
  const limit = widgetLimitMessage(current, screen)
  if (limit) {
    error.value = limit
    return
  }
  const widget = createWidget(type)
  widget.rect.x = Math.max(0, Math.round((current.resolution.width - widget.rect.w) / 2))
  widget.rect.y = Math.max(0, Math.round((current.resolution.height - widget.rect.h) / 2))
  screen.widgets.push(widget)
  selectedWidgetId.value = widget.id
  error.value = null
  record()
}

function removeSelected(): void {
  const screen = activeScreen.value
  if (!screen || selectedWidgetId.value === null) return
  if (!removeWidget(screen, selectedWidgetId.value)) return
  selectedWidgetId.value = null
  error.value = null
  record()
}

function duplicateSelected(): void {
  const current = doc.value
  const screen = activeScreen.value
  if (!current || !screen || selectedWidgetId.value === null) return
  const limit = widgetLimitMessage(current, screen)
  if (limit) {
    error.value = limit
    return
  }
  const copy = duplicateWidget(screen, selectedWidgetId.value)
  if (!copy) return
  selectedWidgetId.value = copy.id
  error.value = null
  record()
}

function moveLayer(amount: -1 | 1): void {
  const screen = activeScreen.value
  if (!screen || selectedWidgetId.value === null) return
  if (!moveWidgetLayer(screen, selectedWidgetId.value, amount)) return
  error.value = null
  record()
}

function onRectCommit(payload: { id: string; rect: UiRect }): void {
  const screen = activeScreen.value
  if (!screen) return
  const widget = findWidget(screen, payload.id)
  if (!widget) return
  widget.rect = { ...payload.rect }
  error.value = null
  record()
}

function onInspectorChanged(): void {
  error.value = null
  record()
}

function addScreen(): void {
  const current = doc.value
  if (!current) return
  if (current.screens.length >= catalog.value.limits.screens) {
    error.value = `最多 ${catalog.value.limits.screens} 个界面`
    return
  }
  const screen = createScreen(`界面 ${current.screens.length + 1}`)
  current.screens.push(screen)
  selectedScreenId.value = screen.id
  selectedWidgetId.value = null
  error.value = null
  record()
}

function deleteActiveScreen(): void {
  const current = doc.value
  const screen = activeScreen.value
  if (!current || !screen) return
  if (current.screens.length <= 1) {
    error.value = '至少保留一个界面'
    return
  }
  if (screen.widgets.length > 0) {
    const confirmed = window.confirm(
      `删除界面「${screen.name}」及其 ${screen.widgets.length} 个控件？`,
    )
    if (!confirmed) return
  }
  const index = current.screens.findIndex((item) => item.id === screen.id)
  if (index < 0) return
  current.screens.splice(index, 1)
  const next = current.screens[Math.min(index, current.screens.length - 1)]
  selectedScreenId.value = next?.id ?? null
  selectedWidgetId.value = null
  error.value = null
  record()
}

function applyHistory(snapshot: UiDocument | null): void {
  if (!snapshot) return
  doc.value = snapshot
  normalizeSelection()
  error.value = null
}

function undo(): void {
  const previous = history.undo()
  historyTick.value += 1
  applyHistory(previous)
  journal('draft.undo')
}

function redo(): void {
  const next = history.redo()
  historyTick.value += 1
  applyHistory(next)
  journal('draft.redo')
}

function performSave(): Promise<boolean> {
  return (async () => {
    const current = doc.value
    if (!current) return false
    const generation = loadGeneration
    const snapshot = JSON.stringify(current)
    const documentForSave = JSON.parse(snapshot) as UiDocument
    saving.value = true
    error.value = null
    try {
      const result = await saves.run<UiSaveResult | null>('ui', async () => {
        let saved = await saveUi(documentForSave, false, { ...version })
        if (generation !== loadGeneration) return null
        if (!saved.saved && saved.requires_overwrite) {
          const message = saved.reason === 'unmanaged_page'
            ? '工程里已有手写的 ui/index.html，保存会覆盖它。继续吗？'
            : 'ui/index.html 在编辑器外被修改过，保存会覆盖它。继续吗？'
          if (!window.confirm(message)) return null
          saved = await saveUi(documentForSave, true, { ...version })
        }
        return saved
      })
      if (result === null) return false
      if (generation !== loadGeneration) return false
      if (!result.saved && result.reason === 'document_modified' && result.revision && doc.value) {
        // Reconcile the live draft, including edits made while the RPC was in flight.
        const remote = result.document
        const local = JSON.parse(JSON.stringify(doc.value)) as UiDocument
        const base = JSON.parse(savedSnapshot.value!) as UiDocument
        const resolution = remote ? reconcile(base, local, remote)
          : { merged: local, conflicts: [{ path: ['UI 文档'], before: undefined, after: '本地草稿' }] }
        let merged = resolution.merged
        if (resolution.conflicts.length) {
          const choice = await resolveConflict({
            title: remote ? '界面有重叠修改' : '界面文档已被删除',
            subject: remote ? '仅对下列冲突项应用选择，其他修改会自动合并。' : '保留本地修改将重新创建文档。',
            fields: resolution.conflicts, allowRemote: !!remote,
            cancelHint: '取消将暂停保存，并保留本地草稿。',
          })
          if (generation !== loadGeneration) return false
          if (JSON.stringify(doc.value) !== JSON.stringify(local)) {
            error.value = '草稿已更新，请重新保存。'
            return false
          }
          recordEdit({ domain: 'ui', action: 'conflict.' + choice, target: { documentId: 'ui' },
            after: resolution.conflicts.map(item => item.path) })
          if (choice === 'cancel') {
            error.value = 'UI 编辑冲突，已保留本地草稿，尚未保存'
            return false
          }
          if (choice === 'remote' && remote) merged = reconcile(base, remote, local).merged
        }
        version = { ...version, revision: result.revision }
        savedSnapshot.value = JSON.stringify(remote)
        doc.value = merged
        lastEdit = JSON.stringify(merged)
        // Never let an old whole-document undo overwrite someone else's fields.
        history.reset(remote ?? merged)
        history.push(merged)
        historyTick.value += 1
        normalizeSelection()
        return true
      }
      if (!result.saved) {
        error.value = '保存失败'
        return false
      }
      unmanaged.value = false
      pageStale.value = false
      version = { ...version, revision: result.revision }
      savedSnapshot.value = snapshot
      return true
    } catch (reason) {
      error.value = describeError(reason)
      return false
    } finally {
      saving.value = false
    }
  })()
}

let committing = false
function prepareCommit(): PreparedDocument {
  if (!doc.value || loading.value || saving.value || saveInFlight || !version.revision || unmanaged.value) {
    throw Error('界面尚未就绪或需要确认覆盖，请先单独保存界面')
  }
  const generation = loadGeneration
  const snapshot = JSON.stringify(doc.value)
  return {
    edit: { method: 'ui.save', document: JSON.parse(snapshot), revision: version.revision },
    lock() { committing = saving.value = true },
    accept(result) {
      if (generation !== loadGeneration) return
      version = { ...version, revision: result.revision }
      savedSnapshot.value = snapshot
      pageStale.value = false
      error.value = null
    },
    release() { committing = saving.value = false },
  }
}

function saveNow(): Promise<boolean> {
  if (committing) return Promise.resolve(false)
  if (saveInFlight) return saveInFlight
  saveInFlight = (async () => {
    if (!doc.value) return true
    let ok = true
    while (ok && doc.value && needsSave.value) {
      ok = await performSave()
    }
    return ok
  })().finally(() => {
    saveInFlight = null
  })
  return saveInFlight
}

function isTypingTarget(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null
  if (!element) return false
  if (element.isContentEditable) return true
  return /^(INPUT|TEXTAREA|SELECT)$/.test(element.tagName)
}

function nudge(dx: number, dy: number): void {
  const current = doc.value
  const widget = selectedWidget.value
  if (!current || !widget) return
  const x = Math.max(0, Math.min(current.resolution.width - widget.rect.w, widget.rect.x + dx))
  const y = Math.max(0, Math.min(current.resolution.height - widget.rect.h, widget.rect.y + dy))
  if (x === widget.rect.x && y === widget.rect.y) return
  widget.rect.x = x
  widget.rect.y = y
  error.value = null
  record()
}

function onKeyDown(event: KeyboardEvent): void {
  if (!props.active || props.disabled || previewOpen.value) return
  if (isTypingTarget(event.target)) return
  const key = event.key
  const modifier = event.ctrlKey || event.metaKey
  if (modifier && key.toLowerCase() === 'z') {
    event.preventDefault()
    if (event.shiftKey) redo()
    else undo()
    return
  }
  if (modifier && key.toLowerCase() === 'y') {
    event.preventDefault()
    redo()
    return
  }
  if (modifier && key.toLowerCase() === 'd') {
    event.preventDefault()
    duplicateSelected()
    return
  }
  if (modifier || event.altKey) return
  if (key === 'Delete' || key === 'Backspace') {
    if (selectedWidget.value) {
      event.preventDefault()
      removeSelected()
    }
    return
  }
  if (!key.startsWith('Arrow')) return
  const step = event.shiftKey ? 10 : 1
  if (key === 'ArrowLeft') nudge(-step, 0)
  else if (key === 'ArrowRight') nudge(step, 0)
  else if (key === 'ArrowUp') nudge(0, -step)
  else if (key === 'ArrowDown') nudge(0, step)
  else return
  event.preventDefault()
}

function syncKeyboard(enabled: boolean): void {
  if (enabled && !listening) {
    window.addEventListener('keydown', onKeyDown)
    listening = true
  } else if (!enabled && listening) {
    window.removeEventListener('keydown', onKeyDown)
    listening = false
  }
}

watch(() => props.active && !props.disabled, syncKeyboard, { immediate: true })

onBeforeUnmount(() => {
  loadGeneration += 1
  if (listening) {
    window.removeEventListener('keydown', onKeyDown)
    listening = false
  }
})

defineExpose({ saveNow, prepareCommit, isSaving: () => saving.value,
  canRefresh: () => !dirty.value && !saving.value && !loading.value,
  refresh: () => reload(true),
})
</script>

<template>
  <div class="ui-editor-panel">
    <template v-if="doc">
      <header class="ui-editor-panel__toolbar">
        <span class="ui-editor-panel__title">界面编辑器</span>
        <button
          type="button"
          class="btn btn--small"
          data-action="save"
          :disabled="!needsSave || saving"
          @click="saveNow"
        >保存</button>
        <button
          type="button"
          class="btn btn--small"
          data-action="preview"
          @click="previewOpen = true"
        >预览</button>
        <button
          type="button"
          class="btn btn--small"
          data-action="undo"
          :disabled="!canUndo"
          @click="undo"
        >撤销</button>
        <button
          type="button"
          class="btn btn--small"
          data-action="redo"
          :disabled="!canRedo"
          @click="redo"
        >重做</button>
        <span class="ui-editor-panel__status">{{ statusLabel }}</span>
      </header>

      <div v-if="error" class="banner ui-editor-panel__banner">{{ error }}</div>
      <div v-if="unmanaged" class="ui-editor-panel__warning">
        检测到工程里已有 ui/index.html，但没有 ui/ui.json；保存前会确认是否覆盖。
      </div>
      <div v-if="pageStale" class="ui-editor-panel__warning">
        ui/index.html 缺失或已与 ui/ui.json 不同步；保存时会重新生成。
      </div>

      <div class="ui-editor-panel__body">
        <aside class="ui-editor-panel__left">
          <section class="ui-editor-panel__section">
            <div class="ui-editor-panel__section-title">控件</div>
            <div class="ui-editor-palette">
              <button
                v-for="type in widgetTypes"
                :key="type"
                type="button"
                class="btn btn--small"
                :data-action="`add-${type}`"
                @click="addWidget(type)"
              >{{ catalog.widgets[type].defaults.name }}</button>
            </div>
          </section>

          <section class="ui-editor-panel__section">
            <div class="ui-editor-panel__section-title">
              <span>界面</span>
              <button type="button" class="icon-btn" title="新增界面" data-action="add-screen" @click="addScreen">＋</button>
            </div>
            <div class="ui-editor-list">
              <button
                v-for="screen in doc.screens"
                :key="screen.id"
                type="button"
                class="ui-editor-list__item"
                :class="{ 'is-active': screen.id === activeScreen?.id }"
                :data-screen-id="screen.id"
                @click="selectScreen(screen.id)"
              >{{ screen.name }}</button>
            </div>
          </section>

          <section class="ui-editor-panel__section">
            <div class="ui-editor-panel__section-title">图层</div>
            <div class="ui-editor-list">
              <button
                v-for="widget in layerWidgets"
                :key="widget.id"
                type="button"
                class="ui-editor-list__item"
                :class="{ 'is-active': widget.id === selectedWidgetId }"
                :data-layer-id="widget.id"
                @click="selectedWidgetId = widget.id"
              >
                <span class="ui-editor-list__name">{{ widget.name || catalog.widgets[widget.type].defaults.name }}</span>
                <span class="ui-editor-list__meta">{{ catalog.widgets[widget.type].defaults.name }}</span>
              </button>
              <p v-if="layerWidgets.length === 0" class="empty">这个界面还没有控件</p>
            </div>
            <div class="ui-editor-panel__layer-actions">
              <button type="button" class="btn btn--small" data-action="layer-up" :disabled="!selectedWidget" @click="moveLayer(1)">上移</button>
              <button type="button" class="btn btn--small" data-action="layer-down" :disabled="!selectedWidget" @click="moveLayer(-1)">下移</button>
              <button type="button" class="btn btn--small" data-action="duplicate" :disabled="!selectedWidget" @click="duplicateSelected">复制</button>
              <button type="button" class="btn btn--small" data-action="delete-widget" :disabled="!selectedWidget" @click="removeSelected">删除</button>
            </div>
          </section>
        </aside>

        <main class="ui-editor-panel__center">
          <UiCanvas
            v-if="activeScreen"
            :document="doc"
            :screen="activeScreen"
            :selected-id="selectedWidgetId"
            :project-url="projectUrl"
            @select="selectedWidgetId = $event"
            @rect-commit="onRectCommit"
          />
          <p v-else class="empty">还没有界面</p>
        </main>

        <aside class="ui-editor-panel__right">
          <UiInspector
            v-if="activeScreen"
            :document="doc"
            :screen="activeScreen"
            :widget="selectedWidget"
            @changed="onInspectorChanged"
            @delete-screen="deleteActiveScreen"
          />
        </aside>
      </div>

      <UiPreview v-if="previewOpen" :document="doc" :active="active" @close="previewOpen = false" />
    </template>

    <div v-else class="ui-editor-panel__empty">
      {{ loading ? '载入中…' : (error || '没有打开的工程') }}
    </div>
  </div>
</template>
