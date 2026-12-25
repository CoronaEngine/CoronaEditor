import { BindingClient, Bindings, type Call, type Params } from './reflectionClient'

export { RemoteObject, type ReflectionSchema } from './reflectionClient'

function native() {
  return (globalThis as { coronaNative?: { __reflection?: Call } }).coronaNative?.__reflection
}

async function dispatch(op: string, params: Params) {
  const call = native()
  if (!call) throw Error('Native reflection unavailable')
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

// Share one revision read across panels. Schedule after completion so a stalled
// scene cannot fill the native queue or deliver stale events after unsubscribe.
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setTimeout> | undefined
let generation = 0

async function watchScene(token: number, last?: number | bigint) {
  try {
    const api = await reflection.bind()
    if (token !== generation) return
    const revision = await api.functions['scene.revision']<number | bigint>()
    if (token !== generation) return
    if (last !== undefined && revision !== last) {
      for (const notify of listeners) {
        try { notify() } catch (error) { console.error(error) }
      }
    }
    last = revision
  } catch (error) {
    if (token === generation) console.error(error)
  }
  if (token === generation) timer = setTimeout(() => watchScene(token, last), 100)
}

export function on(_event: 'scene.changed', listener: () => void) {
  if (!native()) return () => {}
  listeners.add(listener)
  if (listeners.size === 1) void watchScene(++generation)
  return () => {
    if (listeners.delete(listener) && !listeners.size) {
      generation++
      clearTimeout(timer)
    }
  }
}
