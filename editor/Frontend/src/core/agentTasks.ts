import { inject, provide, onScopeDispose, ref, type InjectionKey } from 'vue'
import { request } from '../editorRpc'
import { reflection } from '../reflection'
import type { StoredDocument } from '../blueprint/storage'
import type { UiLoadResult } from '../ui-editor/types'
import type { Difference } from './reconcile'
import { verifyCommit, type DocumentWrite } from './documentCommit'
import type { Conflict, Choice } from './conflicts'
import { recordEdit } from './operations'
import { fieldAt, replaceAt, type createSceneHistory } from './sceneHistory'
import { sameValue } from './panelHistory'

type Point = { x: number; y: number }
type Change<T> = { expected: T; value: T }
export type DocumentCommand =
  | ({ kind: 'ui.text'; screenId: string; widgetId: string } & Change<string>)
  | ({ kind: 'blueprint.rename'; id: string } & Change<string>)
  | ({ kind: 'blueprint.move'; id: string; nodeId: string } & Change<Point>)
const actorLabels = {
  name: '名称', visible: '可见性',
  'transform.position.0': '位置 X', 'transform.position.1': '位置 Y', 'transform.position.2': '位置 Z',
  'transform.scale.0': '缩放 X', 'transform.scale.1': '缩放 Y', 'transform.scale.2': '缩放 Z',
  'transform.rotation.pitch': '俯仰（弧度）', 'transform.rotation.yaw': '偏航（弧度）',
  'transform.rotation.roll': '翻滚（弧度）',
} as const

export type ActorCommand = { kind: 'actor.set'; actor: number; guid: string } & (
  | ({ property: 'visible' } & Change<boolean>)
  | ({ property: 'name' } & Change<string>)
  | ({ property: Exclude<keyof typeof actorLabels, 'name' | 'visible'> } & Change<number>)
)
export interface AgentTask {
  id: string
  sceneId: number
  projectEpoch: number
  commands: (DocumentCommand | ActorCommand)[]
}
export interface AgentResult {
  id: string
  status: 'applied' | 'cancelled' | 'conflict' | 'rejected' | 'failed' | 'busy'
  message: string
  transactionId?: string
}

function check(test: unknown, message = '指令参数无效'): asserts test {
  if (!test) throw Object.assign(Error(message), { code: 'INVALID_ARGUMENT' })
}
function matches(test: unknown): asserts test {
  if (!test) throw Object.assign(Error('目标或版本已变化，请重新读取后再试'), { code: 'CONFLICT' })
}
function name(value: unknown) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 128
}
function point(value: Point) {
  return value && Number.isFinite(value.x) && Number.isFinite(value.y)
}

type Blueprint = StoredDocument & { id: string; revision: string; source_stale: boolean }

export async function planDocuments(scene: number, commands: DocumentCommand[]) {
  const fields: Difference[] = []
  const targets = new Set<string>()
  const edits: DocumentWrite[] = []
  const blueprints = new Map<string, Blueprint>()
  let ui: UiLoadResult | undefined
  function change(path: string[], before: unknown, expected: unknown, after: unknown) {
    const key = JSON.stringify(path)
    check(!targets.has(key), '同一字段只能修改一次')
    targets.add(key)
    matches(sameValue(before, expected))
    check(!sameValue(before, after), '此修改没有变化')
    fields.push({ path, before, after })
  }
  for (const command of commands) {
    if (command.kind === 'ui.text') {
      check(name(command.screenId) && name(command.widgetId) && typeof command.value === 'string' &&
        command.value.length <= 2048)
      if (!ui) {
        ui = structuredClone(await request<UiLoadResult>('ui.load'))
        matches(ui.document && ui.revision && !ui.unmanaged && !ui.page_stale)
        edits.push({ method: 'ui.save', document: ui.document, revision: ui.revision })
      }
      const screen = ui.document?.screens.find(item => item.id === command.screenId)
      const widget = screen?.widgets.find(item => item.id === command.widgetId)
      matches(screen && widget && (widget.type === 'text' || widget.type === 'button'))
      change(['界面', screen.id, widget.id, '文本'], widget.text, command.expected, command.value)
      widget.text = command.value
      continue
    }
    check(command.kind === 'blueprint.rename' || command.kind === 'blueprint.move', '不支持此操作')
    check(name(command.id))
    let bp = blueprints.get(command.id)
    if (!bp) {
      bp = structuredClone(await request<Blueprint>('blueprint.get', { scene, id: command.id }))
      matches(bp?.id === command.id && bp.revision && !bp.source_stale)
      blueprints.set(bp.id, bp)
    }
    if (command.kind === 'blueprint.rename') {
      check(name(command.value))
      change(['蓝图', bp.id, '名称'], bp.name, command.expected, command.value)
      bp.name = command.value
    } else {
      check(name(command.nodeId) && point(command.value) && point(command.expected))
      const node = bp.graph.nodes.find(item => item.id === command.nodeId)
      matches(node)
      const { x, y } = command.value
      change(['蓝图', bp.id, node.id, '坐标'], node.position, command.expected, { x, y })
      node.position = { x, y }
    }
  }
  for (const { id, revision, name, graph, variables } of blueprints.values()) {
    edits.push({ method: 'blueprint.save', id, revision, name, graph, variables })
  }
  return { fields, edits }
}

async function readActor(scene: number, command: ActorCommand) {
  const { actor, guid, property, value } = command
  check(Number.isSafeInteger(actor) && actor >= 0 && name(guid) && Object.hasOwn(actorLabels, property))
  check(property === 'name' ? name(value) : property === 'visible' ? typeof value === 'boolean' :
    typeof value === 'number' && Number.isFinite(Math.fround(value)))
  const path = property.split('.')
  const object = (await reflection.bind()).actor(scene, actor)
  const field = object.properties[path[0]]
  check(field?.writable, '属性不可写')
  const current = await field.get()
  const before = fieldAt(current, path.slice(1))
  matches(await object.properties.guid.get() === guid && before !== undefined && sameValue(before, command.expected))
  check(!sameValue(before, value), '此修改没有变化')
  return { path, before, write: (operationId?: string) => field.set(replaceAt(current, path.slice(1), value), operationId) }
}

interface Host {
  ready(task: AgentTask, surfaces: Set<'scene' | 'ui' | 'blueprint'>): boolean
  review(proposal: Conflict): Promise<Choice>
  history: ReturnType<typeof createSceneHistory>
  applied(surfaces: Set<'scene' | 'ui' | 'blueprint'>, transactionId?: string): void
}

export async function executeTask(task: AgentTask, host: Host): Promise<AgentResult> {
  const journal = recordEdit
  const { id, sceneId: scene, commands } = task
  check(Number.isSafeInteger(scene) && Number.isSafeInteger(task.projectEpoch))
  check(Array.isArray(commands) && commands.length > 0 && commands.length <= 32)
  const surfaces = new Set<'scene' | 'ui' | 'blueprint'>()
  for (const cmd of commands) {
    check(cmd && typeof cmd.kind === 'string')
    surfaces.add(cmd.kind === 'actor.set' ? 'scene' : cmd.kind === 'ui.text' ? 'ui' : 'blueprint')
  }
  check(!surfaces.has('scene') || surfaces.size === 1, '场景和文档请分成两个事务提交')
  function guard() {
    matches(journal === recordEdit)
    check(host.ready(task, surfaces), '工程或编辑状态已变化，请先保存草稿并等待刷新完成')
  }
  guard()
  const first = commands[0]
  const actor = first.kind === 'actor.set' ? first : null
  const plan = actor ? null : await planDocuments(scene, commands as DocumentCommand[])
  const fields: Difference[] = plan?.fields ?? []
  const actors = actor ? commands as ActorCommand[] : []
  const seen = new Set<string>()
  for (const command of actors) {
    const key = command.actor + ':' + command.property
    check(!seen.has(key), '同一物体的同一字段只能修改一次')
    seen.add(key)
    const { before } = await readActor(scene, command)
    guard()
    fields.push({ path: ['Actor #' + command.actor, actorLabels[command.property]], before, after: command.value })
  }
  guard()
  const choice = await host.review({ proposal: true, title: actor ? '修改物体属性' : '提交文档修改',
    subject: actor ? '共 ' + fields.length + ' 项修改，涉及 ' + new Set(actors.map(c => c.actor)).size + ' 个物体。' : '共 ' + fields.length + ' 项修改，涉及 ' + plan!.edits.length + ' 份文档。',
    fields, allowRemote: false, cancelHint: actor ? '确认后修改当前场景，可撤销。' : '确认后将整组文档写入存档，可按事务撤销。' })
  if (choice !== 'local') return { id, status: 'cancelled', message: '已取消任务' }
  guard()
  let transactionId: string | undefined
  if (actors.length > 1) {
    transactionId = await journal.sceneBatch({ commands: actors, taskId: id }, guard)
    host.history.rememberBatch(transactionId, actors.map(cmd => cmd.guid), actors.length)
  } else if (actor) {
    await journal.withActor({ documentId: scene, objectId: actor.actor, property: actor.property }, async lease => {
      const latest = await readActor(scene, actor)
      guard()
      lease.check()
      await latest.write(lease.operationId)
      journal.group([{ action: 'agent.property', domain: 'scene',
        target: { documentId: scene, objectId: actor.actor, property: actor.property },
        before: latest.before, after: actor.value },
        { action: 'agent.applied', domain: 'project', target: { documentId: scene, objectId: id } }], lease)
      if (journal === recordEdit) host.history.remember({ scene, actor: actor.actor, guid: actor.guid,
        path: latest.path, before: latest.before, after: actor.value })
    })
  } else {
    const result = await journal.commit(plan!.edits)
    verifyCommit(plan!.edits, result)
    transactionId = result.transactionId
    journal({ domain: 'project', action: 'agent.applied', target: { documentId: scene, objectId: id },
      after: { transactionId, count: fields.length } })
  }
  if (journal === recordEdit) host.applied(surfaces, transactionId)
  return { id, status: 'applied', message: '已应用 ' + fields.length + ' 项修改', transactionId }
}

type Runner = (task: AgentTask) => Promise<AgentResult>
const key: InjectionKey<Runner> = Symbol('agent tasks')
export function useAgentTasks() {
  const run = inject(key)
  if (!run) throw Error('Agent tasks require an editor workspace')
  return run
}

export function provideAgentTasks(host: Host) {
  const busy = ref(false)
  let closed = false
  onScopeDispose(() => { closed = true })
  const completed = new Set<string>()
  let session = recordEdit
  const run: Runner = async input => {
    const id = input?.id
    if (!name(id) || closed) return { id: '', status: 'rejected', message: '任务或工作区无效' }
    if (busy.value) return { id, status: 'busy', message: '请等待当前任务结束' }
    if (session !== recordEdit) {
      session = recordEdit
      completed.clear()
    }
    if (completed.has(id)) return { id, status: 'rejected', message: '该任务已执行，请使用新的任务编号' }
    busy.value = true
    const logOutcome = (status: AgentResult['status']) => {
      if (session === recordEdit && Number.isSafeInteger(input.sceneId)) {
        session({ domain: 'project', action: 'agent.' + status, target: { documentId: input.sceneId, objectId: id } })
      }
    }
    try {
      const result = await executeTask(structuredClone(input), host)
      if (result.status === 'applied') {
        completed.add(id)
        if (completed.size > 256) completed.delete(completed.keys().next().value!)
      } else logOutcome(result.status)
      return result
    } catch (error) {
      const code = (error as { code?: string })?.code
      const status = code === 'CONFLICT' ? 'conflict' : code === 'INVALID_ARGUMENT' ? 'rejected' : 'failed'
      logOutcome(status)
      return { id, status, message: error instanceof Error ? error.message : '任务执行失败' }
    } finally {
      busy.value = false
    }
  }
  provide(key, run)
  return { run, busy }
}
