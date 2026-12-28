import { BindingClient, Bindings, type Call, type Params } from './reflectionClient'

export { RemoteObject, type ReflectionSchema } from './reflectionClient'

function native() {
  return (globalThis as { coronaNative?: { __reflection?: Call } }).coronaNative?.__reflection
}

// Correlation only. Never infer permission from a label echoed by the SDK.
const localWrites = new Set<string>()
export function isLocalWrite(id: string) { return localWrites.has(id) }

async function dispatch(op: string, params: Params) {
  const call = native()
  if (!call) throw Error('Native reflection unavailable')
  if (typeof params.operationId === 'string' && params.operationId) {
    localWrites.add(params.operationId)
    if (localWrites.size > 512) localWrites.delete(localWrites.values().next().value!)
  }
  return call(op, params)
}

class EditorBindings extends Bindings {
  scene(scene: number) { return this.object('Scene', { scene }) }
  camera(scene: number, camera: number) { return this.object('Camera', { scene, camera }) }
  model(scene: number, model: number) { return this.object('Model', { scene, model }) }
  actor(scene: number, actor: number) { return this.object('Actor', { scene, actor }) }
}

export class ReflectionClient extends BindingClient<EditorBindings> {
  constructor(send: Call = dispatch, version: () => unknown = native) {
    super(EditorBindings, send, version)
  }
}

export const reflection = new ReflectionClient()

type Change = { kind: string; guid: string; property: string; operation_id: string }
type Delta = { sequence: number | bigint; reset_required: boolean; events: Change[] }
type SceneUpdate = { scene: number; reset: boolean; closed?: boolean; camera?: boolean; fields: [string, string, string][] }
type Listener = (change?: SceneUpdate) => void
const listeners = new Set<Listener>()
let streaming = false

function broadcast(change?: SceneUpdate) {
  for (const notify of listeners) {
    try { notify(change) } catch (error) { console.error(error) }
  }
}

export function followScene(scene: number, mode: (enabled: boolean) => void) {
  const token = ++generation
  streaming = true
  clearTimeout(timer)
  mode(true)
  let cursor: number | bigint = 0
  let initial = true
  let idleReads = 0
  function closed() {
    if (token === generation) broadcast({ scene, reset: true, closed: true, fields: [] })
  }
  function consume(delta: Delta) {
    if (token !== generation) return
    if (delta.events.some(event => event.kind === 'SceneReset')) return closed()
    const reset = initial || delta.reset_required || delta.events.some(event =>
      ['ActorCreated', 'ActorDestroyed'].includes(event.kind))
    if (reset || delta.events.length) {
      const fields = new Map<string, [string, string, string]>()
      const camera = delta.reset_required || delta.events.some(event =>
        event.kind === 'CameraChanged' && !isLocalWrite(event.operation_id))
      if (!reset) for (const event of delta.events) {
        if (event.kind === 'CameraChanged') continue
        fields.set(JSON.stringify([event.guid, event.property]), [event.guid, event.property, event.operation_id])
      }
      if (reset || camera || fields.size) broadcast({ scene, reset, ...(camera && { camera }), fields: [...fields.values()] })
    }
    cursor = delta.sequence
    initial = false
    idleReads = reset || delta.events.length ? 0 : idleReads + 1
  }
  async function read() {
    try {
      const world = (await reflection.bind()).scene(scene)
      if (token !== generation) return
      if (!world.methods.changes_since) {
        streaming = false
        mode(false)
        return void watchScene(token)
      }
      const delta = await world.methods.changes_since<Delta>({ args: [cursor] })
      if (token !== generation) return
      consume(delta)
      if (token === generation) timer = setTimeout(read, idleReads < 10 ? 50 : 200)
    } catch (error) {
      if (token !== generation) return
      // A destroyed reflected Scene may expire before its final event can be read.
      try {
        const api = await reflection.bind()
        const scenes = await api.functions['engine.scenes']<{ id: number }[]>({ fields: ['id'] })
        if (!scenes.some(item => item.id === scene)) return closed()
      } catch { /* A transport error does not imply the scene was destroyed. */ }
      if (token !== generation) return
      console.warn('Scene change read failed', error)
      initial = true
      timer = setTimeout(read, 1000)
    }
  }
  const bridge = (globalThis as { coronaNative?: {
    __subscribeScene?: (id: number, notify: (delta: Delta) => void) => number
    __unsubscribeScene?: (id: number) => void
  } }).coronaNative
  let release: (() => void) | undefined
  if (bridge?.__subscribeScene && bridge.__unsubscribeScene) {
    try {
      const id = bridge.__subscribeScene(scene, consume)
      release = () => bridge.__unsubscribeScene!(id)
      // Subscribe before taking the initial snapshot. Changes during the
      // refresh will be delivered by the same registration.
      queueMicrotask(() => {
        if (initial) consume({ sequence: 0, reset_required: true, events: [] })
      })
    } catch (error) {
      console.warn('Scene subscription unavailable', error)
    }
  }
  if (!release) void read()
  return () => {
    release?.()
    release = undefined
    if (token !== generation) return
    streaming = false
    clearTimeout(timer)
    generation++
  }
}
let timer: ReturnType<typeof setTimeout> | undefined
let generation = 0

async function watchScene(token: number, last?: number | bigint) {
  try {
    const api = await reflection.bind()
    if (token !== generation) return
    const revision = await api.functions['scene.revision']<number | bigint>()
    if (token !== generation) return
    if (last !== undefined && revision !== last) {
      broadcast()
    }
    last = revision
  } catch (error) {
    if (token === generation) console.error(error)
  }
  if (token === generation) timer = setTimeout(() => watchScene(token, last), 100)
}

export function on(_event: 'scene.changed', listener: Listener) {
  if (!native()) return () => {}
  listeners.add(listener)
  if (!streaming && listeners.size === 1) void watchScene(++generation)
  return () => {
    if (listeners.delete(listener) && !listeners.size && !streaming) {
      generation++
      clearTimeout(timer)
    }
  }
}
