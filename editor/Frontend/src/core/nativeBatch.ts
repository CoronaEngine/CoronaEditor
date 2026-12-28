import { reflection } from '../reflection'
import type { ActorCommand } from './agentTasks'
import { fieldAt, replaceAt } from './sceneHistory'
import { sameValue } from './panelHistory'

function reverse(commands: ActorCommand[]) {
  return commands.slice().reverse().map(c => ({ ...c, expected: c.value, value: c.expected } as ActorCommand))
}

// Retain only this editor session's undo data. Each compound property is
// read and written as one value, preserving its unedited siblings.
export function nativeBatches(scene: number) {
  const history = new Map<string, { commands: ActorCommand[]; undone: boolean }>()
  const applyBatch = async (input: { commands: ActorCommand[] } | { transactionId: string; redo: boolean },
    guard: () => void) => {
    const operation = crypto.randomUUID()
    const id = 'commands' in input ? operation : input.transactionId
    const entry = history.get(id)
    if ('redo' in input && (!entry || entry.undone !== input.redo)) throw Error('事务已失效')
    const commands = 'commands' in input ? input.commands.map(c => ({ ...c })) :
      input.redo ? entry!.commands : reverse(entry!.commands)
    const groups = new Map<string, ActorCommand[]>()
    for (const c of commands) {
      const key = c.actor + ':' + c.property.split('.')[0]
      const fields = groups.get(key) ?? []
      fields.push(c)
      groups.set(key, fields)
    }
    const api = await reflection.bind()
    async function prepare(fields: ActorCommand[]) {
      const actor = api.actor(scene, fields[0].actor)
      const key = fields[0].property.split('.')[0]
      const values = await actor.read(['guid', key])
      let value = values[key]
      for (const c of fields) {
        const path = c.property.split('.').slice(1)
        if (values.guid !== c.guid || !sameValue(fieldAt(value, path), c.expected)) {
          throw Object.assign(Error('物体身份或属性已变化'), { code: 'CONFLICT' })
        }
        value = replaceAt(value, path, c.value)
      }
      return () => actor.properties[key].set(value, operation)
    }
    for (const fields of groups.values()) await prepare(fields)
    const written: ActorCommand[][] = []
    try {
      for (const fields of groups.values()) {
        const apply = await prepare(fields)
        guard()
        await apply()
        written.push(fields)
      }
      guard()
    } catch (error) {
      let incomplete = false
      for (const fields of written.reverse()) {
        try { await (await prepare(reverse(fields)))() } catch { incomplete = true }
      }
      if (incomplete) throw Error('部分属性无法安全恢复，请刷新核对场景')
      throw error
    }
    if ('commands' in input) {
      for (const [key, item] of history) if (item.undone) history.delete(key)
      history.set(id, { commands, undone: false })
      if (history.size > 100) history.delete(history.keys().next().value!)
    } else entry!.undone = !input.redo
    return { id, operation, commands }
  }
  return Object.assign(applyBatch, { owns: (id: string) => history.has(id) })
}
