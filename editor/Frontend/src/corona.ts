// Typed facade over window.coronaNative.
//
// The engine registers every method on window.coronaNative (see
// CoronaEngine/docs/cef-dynamic-bridge.md). Calls are synchronous and throw on failure;
// this module only adds types and keeps the raw names in one place.

import { actorDescWithBody } from './sceneDesc'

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
  /** 引擎只在创建时显式要了 mechanics 才挂刚体；没有刚体时物理参数写不进去。 */
  has_body?: boolean
}

export interface ActorDesc {
  name?: string
  guid?: string
  transform?: Transform
  visible?: boolean
  geometry?: { model?: string; model_id?: number; import_flags?: number; scale?: number }
  mechanics?: {
    body?: 'static' | 'dynamic' | 'phantom' | 'kinematic'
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

export interface AnimationClipInfo {
  id: string
  name: string
  duration_seconds: number
}

export interface AnimationState {
  clips: AnimationClipInfo[]
  current_clip: string
  target_clip: string
  time_seconds: number
  transition_weight: number
  speed_scale: number
  paused: boolean
  loop: boolean
  finished: boolean
  load_status: string
  load_error: string
}

export interface AnimationDefault {
  clip: string
  loop: boolean
  speed: number
}

export interface CameraInfo {
  id: number
  active: boolean
  pose: { position?: Vec3Json; forward?: Vec3Json; world_up?: Vec3Json; fov?: number }
  view: { open?: boolean; width?: number; height?: number }
  projection?: { near_plane?: number; far_plane?: number; mirrored?: boolean }
}

export type BodyKind = 'static' | 'dynamic' | 'phantom' | 'kinematic'

export interface MechanicsState {
  body: BodyKind
  mass: number
  restitution: number
  damping: number
  lock_linear: [boolean, boolean, boolean]
  lock_angular: [boolean, boolean, boolean]
}

export interface VisionSettings {
  render_mode: string
  denoiser: string
  denoise: boolean
}

export interface MoveInput {
  velocity: Vec3Json
  dt?: number
  jump?: boolean
  turn?: boolean
  facing?: number
}

export interface MoveState {
  valid: boolean
  status: string
  grounded: boolean
  ceiling: boolean
  collided: boolean
  position: Vec3Json
  normal: Vec3Json
  rotation: Vec3Json
}

export interface ScreenshotDesc {
  path: string
  camera?: number
  render_frames?: number
  warmup_frames?: number
  timings_path?: string
}

export interface ScreenshotState {
  done: boolean
  ok: boolean
  status: string
  path: string
}

export interface RecentProject {
  path: string
  name: string
  modified?: number
}

export interface SoundDesc {
  path: string
  volume?: number
  loop?: boolean
  source?: number
}

type RawBridge = Record<string, (...args: unknown[]) => unknown>

const raw: RawBridge | undefined = (window as unknown as { coronaNative?: RawBridge })
  .coronaNative

export const bridgeAvailable = raw !== undefined
export const nativePanelsAvailable =
  typeof raw?.['editor.create_panel'] === 'function'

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
  /** Create one native ImGui-docked editor panel (camera/audio/assets/actor/material). */
  createPanel: (kind: string) => call<void>('editor.create_panel', kind),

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
  actorMechanics: (scene: number, actor: number) =>
    call<MechanicsState>('actor.mechanics', scene, actor),
  setActorMechanics: (scene: number, actor: number, state: MechanicsState) =>
    call<void>('actor.set_mechanics', scene, actor, state),
  moveActor: (scene: number, actor: number, input: MoveInput) =>
    call<void>('actor.move', scene, actor, input),
  actorMoveState: (scene: number, actor: number) =>
    call<MoveState>('actor.move_state', scene, actor),
  setFootPlant: (
    scene: number,
    actor: number,
    bone: string,
    chainLength = 3,
    damping = 0.88,
    weightDecay = 0.8,
  ) =>
    call<void>('actor.set_foot_plant', scene, actor, bone, chainLength, damping, weightDecay),
  clearFootPlant: (scene: number, actor: number, bone: string) =>
    call<void>('actor.clear_foot_plant', scene, actor, bone),
  animationState: (scene: number, actor: number) =>
    call<AnimationState>('actor.animation_state', scene, actor),
  playAnimation: (scene: number, actor: number, clip: string, blendSeconds = 0.2) =>
    call<void>('actor.play_animation', scene, actor, clip, blendSeconds),
  pauseAnimation: (scene: number, actor: number, paused: boolean) =>
    call<void>('actor.pause_animation', scene, actor, paused),
  stopAnimation: (scene: number, actor: number) =>
    call<void>('actor.stop_animation', scene, actor),
  setAnimationSpeed: (scene: number, actor: number, speed: number) =>
    call<void>('actor.set_animation_speed', scene, actor, speed),
  setAnimationLoop: (scene: number, actor: number, loop: boolean) =>
    call<void>('actor.set_animation_loop', scene, actor, loop),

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
  cameraVision: (scene: number, camera: number) =>
    call<VisionSettings>('camera.vision', scene, camera),
  setCameraVision: (scene: number, camera: number, settings: Partial<VisionSettings>) =>
    call<void>('camera.set_vision', scene, camera, settings),

  // audio
  playSound: (scene: number, desc: SoundDesc) =>
    call<number>('scene.play_sound', scene, desc),
  stopSound: (scene: number, sound: number) => call<void>('scene.stop_sound', scene, sound),
  soundCount: (scene: number) => call<number>('scene.sound_count', scene),

  // screenshots
  requestScreenshot: (scene: number, desc: ScreenshotDesc) =>
    call<number>('scene.request_screenshot', scene, desc),
  screenshotState: (scene: number, screenshot: number) =>
    call<ScreenshotState>('scene.screenshot_state', scene, screenshot),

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

/** Shared import path: import, wait for readiness, create the actor, release the temporary handle. */
export async function importModelAndCreateActor(
  scene: number,
  path: string,
): Promise<number> {
  const model = corona.importModel(scene, path)
  const state = await waitForModel(scene, model)
  if (state !== 'ready') throw new Error(`模型导入失败：${state}`)
  const name = path.split(/[\\/]/).filter(Boolean).pop() ?? 'model'
  const actor = corona.createActor(
    scene,
    actorDescWithBody({ name, geometry: { model_id: model } }),
  )
  corona.releaseModel(scene, model)
  return actor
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

// ---------------------------------------------------------------------------
// Editor signals: the page posts a name, the runtime does the work, the page
// collects the settled result. C++ only forwards; `embedded_python/signals.py`
// decides what a name means (project.* and blueprint.* are the ones registered
// today; the blueprint store uses `request` through this channel).
// ---------------------------------------------------------------------------

export interface SignalResult {
  id: number
  ok: boolean
  json: string
}

export const editor = {
  /** Queue one signal; 0 means the mailbox is full. */
  signal: (name: string, payload: unknown = {}) =>
    call<number>('editor.signal', name, JSON.stringify(payload)),
  /** Settled results the page has not collected yet; reading empties the mailbox. */
  results: () => call<SignalResult[]>('editor.results'),
  /** Settle pending scene writes so a save sees what the user just did. */
  flush: () => call<void>('engine.flush'),
  /** Native dock panel: one tab per kind (camera/audio/assets/actor/material). */
  createPanel: (kind: string) => call<void>('editor.create_panel', kind),
}

/** Settled results drained but not claimed yet; the next waiter picks them up. */
const settledResults: SignalResult[] = []

function collectSettled(): SignalResult[] {
  settledResults.push(...editor.results())
  return settledResults
}

/** Poll until the runtime settles `id`, then return its payload.
 *
 * An import is one blocking call: the scene SDK creates actors one per DAG frame, so a scene with
 * several hundred actors legitimately runs for minutes. The deadline only has to catch a runtime
 * that never settles at all, which is why it is generous.
 */
export async function waitForSignal(id: number, timeoutMs = 900_000): Promise<SignalResult> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const at = collectSettled().findIndex((entry) => entry.id === id)
    if (at >= 0) return settledResults.splice(at, 1)[0]
    if (Date.now() > deadline) throw new Error(`signal ${id} did not settle in time`)
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

/**
 * Post one signal and resolve with its parsed result.
 * A refused handler throws an Error carrying the business `code`.
 */
export async function request<T = unknown>(name: string, payload: unknown = {}): Promise<T> {
  const id = editor.signal(name, payload)
  if (id <= 0) throw new Error('编辑器信号队列已满，请稍后重试')
  const settled = await waitForSignal(id)
  const data = settled.json ? JSON.parse(settled.json) : {}
  if (!settled.ok) {
    const error = new Error((data as { message?: string }).message ?? `${name} 失败`)
    ;(error as Error & { code?: string }).code = (data as { code?: string }).code
    const details = (data as { details?: unknown }).details
    if (details !== undefined) {
      ;(error as Error & { details?: unknown }).details = details
    }
    throw error
  }
  return data as T
}

export const project = {
  create: (payload: { base_dir: string; dir_stem: string }) =>
    request('project.create', payload),
  current: () => request('project.current', {}),
  recent: (base_dir = 'CoronaProjects') =>
    request('project.recent', { base_dir }),
  open: (path: string) => request('project.open', { path }),
  save: (metadata?: Record<string, unknown>) => request('project.save', { metadata }),
  importScene: (path: string) => request('project.import', { path }),
  close: () => request('project.close'),
  actorAnimationGet: (scene: number, actorGuid: string) =>
    request<AnimationDefault>('project.actor_animation_get', { scene, actor_guid: actorGuid }),
  actorAnimationSet: (
    scene: number,
    actorGuid: string,
    animation: AnimationDefault,
  ) =>
    request<AnimationDefault>('project.actor_animation_set', {
      scene,
      actor_guid: actorGuid,
      ...animation,
    }),
}

export interface PlayState {
  active: boolean
  project?: string | null
  scene?: number | null
  modules?: number
  error?: string | null
  state?: string | null
}

/** In-process Play: saves the editor project, runs a GameRuntime, and restores on stop. */
export const play = {
  state: () => request<PlayState>('editor.play_state'),
  start: () => request<PlayState>('editor.play'),
  stop: () => request<PlayState>('editor.stop'),
}

/** Native file dialog; resolves with an absolute path, or null when the host has none. */
export function pickPath(title = '打开', filters = '', folder = false): Promise<string | null> {
  const native = (window as unknown as { coronaNative?: Record<string, unknown> }).coronaNative
  if (!native || typeof native['editor.pick_path'] !== 'function') {
    return Promise.resolve(null)
  }
  return new Promise((resolve) => {
    const off = on('editor.path', (payload) => {
      off()
      const chosen = (payload as { path?: string | null } | null)?.path
      resolve(chosen ?? null)
    })
    call<void>('editor.pick_path', title, filters, folder)
  })
}
