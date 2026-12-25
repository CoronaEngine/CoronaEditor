// Editor services and object operations use Python RPC. The native bridge
// returns a Promise for camera creation and immediate values for snapshots.
import { reflection } from './reflection'
import { request } from './editorRpc'
export { request }

import { actorDescWithBody } from './sceneDesc'

export interface SceneInfo {
  id: number
  name: string
  enabled: boolean
  simulation: boolean
}

export type Vec3Json = [number, number, number]

export interface SceneEnvironment {
  sun_direction: Vec3Json
  sun_intensity: number
  sky_intensity: number
  authored_lighting: boolean
}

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
function call<T>(method: string, ...args: unknown[]): T {
  const fn = raw?.[method]
  if (!fn) {
    throw new Error(`coronaNative is missing "${method}" (host did not install the bridge)`)
  }
  return fn(...args) as T
}

export const corona = {
  // scenes
  async listScenes(): Promise<SceneInfo[]> {
    const api = await reflection.bind()
    const items = await api.functions['engine.scenes']<Array<Omit<SceneInfo, 'simulation'> & { simulation_enabled: boolean }>>({
      fields: ['id', 'name', 'enabled', 'simulation_enabled'],
    })
    return items.map(({ simulation_enabled, ...scene }) => ({ ...scene, simulation: simulation_enabled }))
  },
  async createScene(name: string) {
    const api = await reflection.bind()
    return (await api.functions['engine.create_scene']<{ id: number }>({ args: [name], fields: ['id'] })).id
  },
  async destroyScene(scene: number) {
    await (await reflection.bind()).scene(scene).methods.destroy()
  },
  sceneEnvironment: (scene: number) =>
    request<SceneEnvironment>('editor.environment.get', { scene }),
  setSceneEnvironment: (scene: number, patch: Partial<Omit<SceneEnvironment, 'authored_lighting'>>) =>
    request<SceneEnvironment>('editor.environment.set', { scene, patch }),

  // Project only displayed fields to avoid retaining handles on repeated refreshes.
  async listActors(scene: number): Promise<ActorSummary[]> {
    const api = await reflection.bind()
    const items = await api.scene(scene).properties.actors.get<Array<Omit<ActorSummary, 'asset'> & { asset_state: AssetState }>>(
      ['id', 'guid', 'name', 'visible', 'asset_state', 'transform', 'has_body'])
    return items.map(({ asset_state, ...actor }) => ({ ...actor, asset: asset_state }))
  },
  async createActor(scene: number, desc: ActorDesc) {
    const api = await reflection.bind()
    return (await api.scene(scene).methods.create_actor<{ id: number }>({ kwargs: { desc }, fields: ['id'] })).id
  },
  async destroyActor(scene: number, actor: number) {
    await (await reflection.bind()).actor(scene, actor).methods.destroy()
  },
  actorInfo: (scene: number, actor: number) => call<ActorInfo>('actor.info', scene, actor),
  setMaterials: (scene: number, actor: number, materials: MaterialState[]) =>
    call<void>('actor.set_materials', scene, actor, materials),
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
  async createCamera(scene: number, desc: Record<string, unknown>): Promise<number> {
    // Older native bridges and previews may still return the ID directly.
    return call<Promise<number> | number>('camera.create', scene, desc)
  },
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
  async playSound(scene: number, { source, ...desc }: SoundDesc) {
    const api = await reflection.bind()
    return api.scene(scene).methods.play_sound<number | bigint>({ args: [desc, source ?? 0] })
  },
  async stopSound(scene: number, sound: number | bigint) {
    const api = await reflection.bind()
    // SoundId is unsigned, but the legacy stop function takes the same bits as int64.
    const parameter = api.schema.functions['scene.stop_sound'].parameters[1]
    if (parameter.type === 'int64' && typeof sound === 'bigint' && BigInt.asUintN(64, sound) === sound) {
      sound = BigInt.asIntN(64, sound)
    }
    return api.functions['scene.stop_sound']({ args: [scene, sound] })
  },
  async soundCount(scene: number) {
    const api = await reflection.bind()
    return api.functions['scene.sound_count']<number>({ args: [scene] })
  },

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
  const actor = await corona.createActor(
    scene,
    actorDescWithBody({ name, geometry: { model_id: model } }),
  )
  corona.releaseModel(scene, model)
  return actor
}

export { on } from './editorRpc'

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
export async function pickPath(title = '打开', filters = '', folder = false): Promise<string | null> {
  if (typeof raw?.['editor.pick_path'] !== 'function') return null
  return call<Promise<string | null>>('editor.pick_path', title, filters, folder)
}
