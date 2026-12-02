// Typed facade over window.coronaNative.
//
// The engine registers every method on window.coronaNative (see
// CoronaEngine/docs/cef-dynamic-bridge.md). Calls are synchronous and throw on failure;
// this module only adds types and keeps the raw names in one place.

export interface SceneInfo {
  id: number
  name: string
  enabled: boolean
  simulation: boolean
}

export type Vec3Json = [number, number, number]

export interface EulerRadians {
  pitch?: number
  yaw?: number
  roll?: number
}

export interface Transform {
  position?: Vec3Json
  rotation?: EulerRadians
  scale?: Vec3Json
}

export interface AssetSummary {
  ready: number
  loading: number
  failed: number
}

export type AssetState = 'queued' | 'loading' | 'ready' | 'failed'

export interface ActorSummary {
  id: number
  guid: string
  name: string
  visible: boolean
  asset: AssetState
  transform: Transform
}

export interface ActorInfo extends ActorSummary {
  bounds?: { min: Vec3Json; max: Vec3Json }
  materials?: MaterialState[]
}

export interface ActorDesc {
  name?: string
  guid?: string
  transform?: Transform
  visible?: boolean
  geometry?: { model?: string; model_id?: number; import_flags?: number; scale?: number }
  mechanics?: {
    body?: 'static' | 'dynamic' | 'phantom'
    mass?: number
    restitution?: number
    damping?: number
    lock_linear?: [boolean, boolean, boolean]
    lock_angular?: [boolean, boolean, boolean]
  }
  materials?: MaterialState[]
}

export interface MaterialState {
  name?: string
  index?: number
  base_color?: [number, number, number, number]
  emissive?: Vec3Json
  metallic?: number
  roughness?: number
  [key: string]: unknown
}

export interface CameraInfo {
  id: number
  active: boolean
  pose: { position?: Vec3Json; forward?: Vec3Json; world_up?: Vec3Json; fov?: number }
  view: { open?: boolean; width?: number; height?: number }
  projection?: { near_plane?: number; far_plane?: number; mirrored?: boolean }
}

type RawBridge = Record<string, (...args: unknown[]) => unknown>

const raw: RawBridge | undefined = (window as unknown as { coronaNative?: RawBridge })
  .coronaNative

export const bridgeAvailable = raw !== undefined

function call<T>(method: string, ...args: unknown[]): T {
  const fn = raw?.[method]
  if (!fn) {
    throw new Error(`coronaNative is missing "${method}" (host did not install the bridge)`)
  }
  return fn(...args) as T
}

export const corona = {
  // engine
  info: () => call<{ version: string; initialized: boolean; should_exit: boolean }>('engine.info'),

  // scenes
  listScenes: () => call<SceneInfo[]>('scene.list'),
  createScene: (name: string) => call<number>('scene.create', name),
  destroyScene: (scene: number) => call<void>('scene.destroy', scene),
  sceneInfo: (scene: number) =>
    call<SceneInfo & { assets: AssetSummary; actors: number; cameras: number }>(
      'scene.info',
      scene,
    ),
  setSceneEnabled: (scene: number, enabled: boolean) =>
    call<void>('scene.set_enabled', scene, enabled),
  setEnvironment: (scene: number, environment: Record<string, unknown>) =>
    call<void>('scene.set_environment', scene, environment),

  // actors
  listActors: (scene: number) => call<ActorSummary[]>('actor.list', scene),
  createActor: (scene: number, desc: ActorDesc) => call<number>('actor.create', scene, desc),
  destroyActor: (scene: number, actor: number) => call<void>('actor.destroy', scene, actor),
  actorInfo: (scene: number, actor: number) => call<ActorInfo>('actor.info', scene, actor),
  setTransform: (scene: number, actor: number, transform: Transform) =>
    call<void>('actor.set_transform', scene, actor, transform),
  setVisible: (scene: number, actor: number, visible: boolean) =>
    call<void>('actor.set_visible', scene, actor, visible),
  setActorName: (scene: number, actor: number, name: string) =>
    call<void>('actor.set_name', scene, actor, name),
  setMaterials: (scene: number, actor: number, materials: MaterialState[]) =>
    call<void>('actor.set_materials', scene, actor, materials),

  // cameras
  listCameras: (scene: number) => call<CameraInfo[]>('camera.list', scene),
  createCamera: (scene: number, desc: Record<string, unknown>) =>
    call<number>('camera.create', scene, desc),
  destroyCamera: (scene: number, camera: number) => call<void>('camera.destroy', scene, camera),
  setCameraPose: (scene: number, camera: number, pose: Record<string, unknown>) =>
    call<void>('camera.set_pose', scene, camera, pose),
  setCameraView: (scene: number, camera: number, view: Record<string, unknown>) =>
    call<void>('camera.set_view', scene, camera, view),
  setActiveCamera: (scene: number, camera: number) =>
    call<void>('camera.set_active', scene, camera),

  // models
  importModel: (scene: number, path: string) => call<number>('model.import', scene, path),
  modelState: (scene: number, model: number) => call<AssetState>('model.state', scene, model),
  releaseModel: (scene: number, model: number) => call<void>('model.release', scene, model),
}

/** Polls until the model leaves queued/loading. The engine ticks in the host loop. */
export async function waitForModel(
  scene: number,
  model: number,
  timeoutMs = 30_000,
): Promise<AssetState> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const state = corona.modelState(scene, model)
    if (state === 'ready' || state === 'failed') return state
    if (Date.now() > deadline) throw new Error(`model ${model} did not settle in time`)
    await new Promise((resolve) => setTimeout(resolve, 16))
  }
}

// ---------------------------------------------------------------------------
// Events: the engine pushes `scene.changed` / `model.state` through
// window.__coronaEmit (see Corona::Systems::UI::publish_dynamic_event).
// ---------------------------------------------------------------------------

type EventHandler = (payload: unknown) => void
const listeners = new Map<string, Set<EventHandler>>()

;(window as unknown as { __coronaEmit?: (name: string, payload: unknown) => void }).__coronaEmit = (
  name,
  payload,
) => {
  listeners.get(name)?.forEach((handler) => handler(payload))
}

export function on(event: string, handler: EventHandler): () => void {
  let set = listeners.get(event)
  if (!set) {
    set = new Set()
    listeners.set(event, set)
  }
  set.add(handler)
  return () => {
    set?.delete(handler)
  }
}
