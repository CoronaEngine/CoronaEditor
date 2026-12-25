// Engine objects use native reflection. Python RPC handles editor services.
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
  vision?: VisionSettings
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
  async sceneEnvironment(scene: number): Promise<SceneEnvironment> {
    const world = (await reflection.bind()).scene(scene)
    const { environment, has_authored_lighting } = await world.read<{
      environment: SceneEnvironment; has_authored_lighting: boolean
    }>(['environment', 'has_authored_lighting'])
    const { sun_direction, sun_intensity, sky_intensity } = environment
    return { sun_direction, sun_intensity, sky_intensity, authored_lighting: has_authored_lighting }
  },
  async setSceneEnvironment(scene: number, patch: Partial<Omit<SceneEnvironment, 'authored_lighting'>>) {
    await (await reflection.bind()).scene(scene).properties.environment.set(patch)
    return corona.sceneEnvironment(scene)
  },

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
  async actorInfo(scene: number, actor: number): Promise<ActorInfo> {
    const obj = (await reflection.bind()).actor(scene, actor)
    const { asset_state, ...info } = await obj.read<Omit<ActorInfo, 'asset'> & { asset_state: AssetState }>(
      ['id', 'guid', 'name', 'visible', 'asset_state', 'transform', 'has_body', 'bounds', 'materials'])
    return { ...info, asset: asset_state }
  },
  async setMaterials(scene: number, actor: number, materials: MaterialState[]) {
    await (await reflection.bind()).actor(scene, actor).properties.materials.set(materials)
  },
  async animationState(scene: number, actor: number) {
    return (await reflection.bind()).actor(scene, actor).properties.animation.get<AnimationState>()
  },
  async playAnimation(scene: number, actor: number, clip: string, blendSeconds = 0.2) {
    await (await reflection.bind()).actor(scene, actor).methods.play_animation({ args: [clip, blendSeconds] })
  },
  async pauseAnimation(scene: number, actor: number, paused: boolean) {
    await (await reflection.bind()).actor(scene, actor).methods.pause_animation({ args: [paused] })
  },
  async stopAnimation(scene: number, actor: number) {
    await (await reflection.bind()).actor(scene, actor).methods.stop_animation()
  },
  async setAnimationSpeed(scene: number, actor: number, speed: number) {
    await (await reflection.bind()).actor(scene, actor).methods.set_animation_speed({ args: [speed] })
  },
  async setAnimationLoop(scene: number, actor: number, loop: boolean) {
    await (await reflection.bind()).actor(scene, actor).methods.set_animation_loop({ args: [loop] })
  },

  async listCameras(scene: number) {
    return (await reflection.bind()).scene(scene).properties.cameras.get<CameraInfo[]>(
      ['id', 'active', 'pose', 'view', 'projection', 'vision'])
  },
  async createCamera(scene: number, desc: Record<string, unknown>) {
    const world = (await reflection.bind()).scene(scene)
    return (await world.methods.create_camera<{ id: number }>({ args: [desc], fields: ['id'] })).id
  },
  async destroyCamera(scene: number, camera: number) {
    await (await reflection.bind()).camera(scene, camera).methods.destroy()
  },
  async setCameraPose(scene: number, camera: number, pose: CameraInfo['pose']) {
    await (await reflection.bind()).camera(scene, camera).properties.pose.set(pose)
  },
  async setCameraView(scene: number, camera: number, view: CameraInfo['view']) {
    await (await reflection.bind()).camera(scene, camera).properties.view.set(view)
  },
  async setActiveCamera(scene: number, camera: number) {
    await (await reflection.bind()).camera(scene, camera).methods.activate()
  },
  async setCameraVision(scene: number, camera: number, settings: Partial<VisionSettings>) {
    await (await reflection.bind()).camera(scene, camera).properties.vision.set(settings)
  },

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

  async requestScreenshot(scene: number, desc: ScreenshotDesc) {
    return (await reflection.bind()).scene(scene).methods.request_screenshot<number | bigint>({ kwargs: { ...desc } })
  },
  async screenshotState(scene: number, screenshot: number | bigint) {
    return (await reflection.bind()).scene(scene).methods.screenshot_state<ScreenshotState>({ args: [screenshot] })
  },
  async importModel(scene: number, path: string) {
    const world = (await reflection.bind()).scene(scene)
    return (await world.methods.import_model<{ id: number }>({ args: [path], fields: ['id'] })).id
  },
  async modelState(scene: number, model: number) {
    return (await reflection.bind()).model(scene, model).properties.state.get<AssetState>()
  },
  async releaseModel(scene: number, model: number) {
    await (await reflection.bind()).model(scene, model).methods.release()
  },
}

/** Polls until the model leaves queued/loading. The engine ticks in the host loop. */
export async function waitForModel(
  scene: number,
  model: number,
  timeoutMs = 30_000,
): Promise<AssetState> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const state = await corona.modelState(scene, model)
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
  const model = await corona.importModel(scene, path)
  try {
    const state = await waitForModel(scene, model)
    if (state !== 'ready') throw new Error('模型导入失败：' + state)
    const name = path.split(/[\\/]/).filter(Boolean).pop() ?? 'model'
    return await corona.createActor(scene, actorDescWithBody({ name, geometry: { model_id: model } }))
  } finally {
    await corona.releaseModel(scene, model)
  }
}

export { on } from './reflection'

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
