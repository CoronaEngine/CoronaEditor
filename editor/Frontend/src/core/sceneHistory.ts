import { reflection } from '../reflection'
import { shallowReactive } from 'vue'
import { corona, type ActorDesc } from '../corona'
import { recordEdit, type Edit } from './operations'
import { panelLabels, replayPanel, sameValue } from './panelHistory'

export type FieldPath = (string | number)[]

export function fieldAt(source: unknown, path: FieldPath) {
  return path.reduce<unknown>((item, key) =>
    item && typeof item === 'object' ? (item as Record<string, unknown>)[key] : undefined, source)
}

export function replaceAt(source: unknown, path: FieldPath, value: unknown): unknown {
  if (!path.length) return value
  const [key, ...rest] = path
  if (Array.isArray(source)) {
    const copy = source.slice()
    copy[Number(key)] = replaceAt(copy[Number(key)], rest, value)
    return copy
  }
  const record = source as Record<string, unknown>
  return { ...record, [key]: replaceAt(record[key], rest, value) }
}

interface Change {
  scene: number
  actor: number
  guid: string
  path: FieldPath
  before: unknown
  after: unknown
}

type Entry =
  | { kind: 'batch'; label: string; guids: string[]; transactionId: string }
  | { kind: 'field'; label: string; change: Change }
  | { kind: 'panel'; label: string; edits: Edit[]; guid?: string }
  | { kind: 'create' | 'delete'; label: string; scene: number; snapshot: BlankActor }

type BlankActor = ActorDesc & { guid: string }

// Only actors created without geometry in this workspace can be reconstructed.
// An arbitrary loaded actor may own resources not exposed by the reflection API.
async function readBlank(scene: number, id: number, guid: string): Promise<BlankActor> {
  const info = await corona.actorInfo(scene, id)
  if (!guid || info.guid !== guid || !info.has_body) throw Error('无法核对 Actor 身份和刚体')
  const object = (await reflection.bind()).actor(scene, id)
  const mechanics = await object.properties.mechanics.get<ActorDesc['mechanics']>()
  return structuredClone({ guid, name: info.name, visible: info.visible, transform: info.transform,
    materials: info.materials ?? [], mechanics })
}

export function createSceneHistory() {
  const done = shallowReactive<Entry[]>([])
  const undone = shallowReactive<Entry[]>([])
  const local = shallowReactive(new Map<string, number>())
  const restored = new Map<string, number>()
  let generation = 0
  let busy = false

  function push(entry: Entry) {
    generation++
    done.push(entry)
    if (done.length > 100) done.shift()
    undone.length = 0
  }

  function remember(change: Change) {
    if (sameValue(change.before, change.after)) return
    push({ kind: 'field', label: change.path.join('.'), change })
  }

  function rememberBatch(transactionId: string, guids: string[], count: number) {
    push({ kind: 'batch', label: '批量修改（' + count + ' 项）', guids: [...new Set(guids)], transactionId })
  }

  function rememberPanel(changes: Edit[], guid?: string) {
    const edits = changes.filter(edit => panelLabels[edit.action] && edit.before !== undefined &&
      edit.after !== undefined).map(edit => {
      if (['camera.pose', 'camera.view', 'camera.vision'].includes(edit.action)) {
        const previous = edit.before as Record<string, unknown>
        const keys = Object.keys(edit.after as object)
        if (keys.some(key => previous[key] === undefined)) return null
        return { ...edit, before: Object.fromEntries(keys.map(key => [key, previous[key]])) }
      }
      return edit
    }).filter((edit): edit is Edit => !!edit && !sameValue(edit.before, edit.after))
    if (!edits.length) return
    push({ kind: 'panel', label: panelLabels[edits[0].action], guid,
      edits: JSON.parse(JSON.stringify(edits)) })
  }

  function clear() {
    generation++
    done.length = undone.length = 0
    local.clear()
    restored.clear()
  }

  function canRestore(id: number, guid: string) {
    return local.get(guid) === id
  }

  async function trackCreation(scene: number, id: number, guid: string) {
    const journal = recordEdit
    const snapshot = await readBlank(scene, id, guid)
    if (journal !== recordEdit) return
    local.set(guid, id)
    push({ kind: 'create', label: '创建 ' + snapshot.name, scene, snapshot })
  }

  async function remove(scene: number, id: number, guid: string) {
    const journal = recordEdit
    const snapshot = canRestore(id, guid) ? await readBlank(scene, id, guid) : null
    if (!snapshot && guid && (await corona.actorInfo(scene, id)).guid !== guid) {
      throw Error('Actor 身份已变化，已停止删除')
    }
    if (journal !== recordEdit) return
    await corona.destroyActor(scene, id)
    if (journal !== recordEdit) return
    local.delete(guid)
    if (snapshot) push({ kind: 'delete', label: '删除 ' + snapshot.name, scene, snapshot })
    else {
      // An irreversible deletion invalidates entries referencing that actor.
      for (let i = done.length - 1; i >= 0; i--) {
        const entry = done[i]
        if (entry.kind === 'batch' ? entry.guids.includes(guid) :
            (entry.kind === 'field' ? entry.change.guid :
              entry.kind === 'panel' ? entry.guid : entry.snapshot.guid) === guid) done.splice(i, 1)
      }
      undone.length = 0
      generation++
    }
  }

  async function apply(redo: boolean) {
    const from = redo ? undone : done
    const to = redo ? done : undone
    const entry = from.at(-1)
    if (!entry || busy) return false
    const token = generation
    const journal = recordEdit
    const valid = () => token === generation && journal === recordEdit
    busy = true
    try {
      if (entry.kind === 'batch') {
        await journal.sceneBatch({ transactionId: entry.transactionId, redo }, () => {
          if (!valid()) throw Error('撤销历史已变化')
        })
      } else if (entry.kind === 'field') {
        const { scene, actor, guid, path, before, after } = entry.change
        const id = restored.get(guid) ?? actor
        const target = { documentId: scene, objectId: id, property: path.join('.') }
        const [name, ...rest] = path
        const expected = redo ? before : after
        const value = redo ? after : before
        const applied = await journal.withActor(target, async lease => {
          const object = (await reflection.bind()).actor(scene, id)
          const property = object.properties[name]
          const current = await property.get()
          const currentGuid = await object.properties.guid.get()
          if (!valid()) return false
          const actual = fieldAt(current, rest)
          if (!guid || currentGuid !== guid || !sameValue(expected, actual)) {
            journal({ domain: 'scene', action: 'history.conflict', target, before: expected, after: actual })
            throw new Error('对象或属性已有其他修改，已保留当前值')
          }
          lease.check()
          await property.set(replaceAt(current, rest, value), lease.operationId)
          journal({ domain: 'scene', action: redo ? 'property.redo' : 'property.undo',
            target, before: expected, after: value }, lease)
          return true
        })
        if (!applied) return false
      } else if (entry.kind === 'panel') {
        const actor = entry.guid ? restored.get(entry.guid) ?? Number(entry.edits[0].target.objectId) : undefined
        await replayPanel(entry.edits, redo, actor, entry.guid, valid)
      } else {
        const { snapshot, scene } = entry
        const { guid } = snapshot
        const reCreate = (entry.kind === 'create') === redo
        if (reCreate) {
          if ((await corona.listActors(scene)).some(actor => actor.guid === guid)) {
            throw Error('场景中已有相同 GUID 的 Actor，已停止恢复')
          }
          if (!valid()) return false
          const id = await corona.createActor(scene, snapshot)
          if (!valid()) return false
          local.set(guid, id)
          restored.set(guid, id)
        } else {
          const id = local.get(guid)
          if (id === undefined || !sameValue(await readBlank(scene, id, guid), snapshot)) {
            throw Error('Actor 已被修改，已保留当前对象')
          }
          if (!valid()) return false
          await corona.destroyActor(scene, id)
          if (!valid()) return false
          local.delete(guid)
        }
        journal({ domain: 'scene', action: 'actor.' + entry.kind + (redo ? '.redo' : '.undo'),
          target: { documentId: scene, objectId: guid } })
      }
      if (!valid()) return false
      from.pop()
      to.push(entry)
      return true
    } finally {
      busy = false
    }
  }

  return {
    remember, rememberBatch, rememberPanel, trackCreation, canRestore, remove, apply, clear,
    disableRestore(guid: string) {
      local.delete(guid)
      generation++
      undone.length = 0
      for (let i = done.length - 1; i >= 0; i--) {
        const entry = done[i]
        if ((entry.kind === 'create' || entry.kind === 'delete') && entry.snapshot.guid === guid) done.splice(i, 1)
      }
    },
    get undoLabel() { return done.at(-1)?.label },
    get redoLabel() { return undone.at(-1)?.label },
  }
}
