// Engine objects use native reflection. Python RPC handles editor services.
import { reflection } from './reflection'
import { request } from './editorRpc'
import { recordEdit } from './core/operations'
export { request }

import { actorDescWithBody } from './sceneDesc'

import type { EditLease } from './core/actorLease'
import type { Edit } from './core/operations'

type Api = Awaited<ReturnType<typeof reflection.bind>>

// A grouped command passes its existing lease through validation, writes and rollback.
// A standalone facade call reserves the same scope before touching native state.
function write<T>(target: Edit['target'], held: EditLease | undefined,
  apply: (api: Api, lease: EditLease) => Promise<T>) {
  const execute = async (lease: EditLease) => {
    const api = await reflection.bind()
    lease.check(target)
    return apply(api, lease)
  }
  return held ? execute(held) : recordEdit.withResource(target, execute)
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
  async destroyScene(scene: number, lease?: EditLease) {
    await write({ documentId: scene, kind: 'scene' }, lease, (api, edit) =>
      api.scene(scene).methods.destroy({ operationId: edit.operationId }))
  },
  async sceneEnvironment(scene: number): Promise<SceneEnvironment> {
    const world = (await reflection.bind()).scene(scene)
    const { environment, has_authored_lighting } = await world.read<{
      environment: SceneEnvironment; has_authored_lighting: boolean
    }>(['environment', 'has_authored_lighting'])
    const { sun_direction, sun_intensity, sky_intensity } = environment
    return { sun_direction, sun_intensity, sky_intensity, authored_lighting: has_authored_lighting }
  },
  async setSceneEnvironment(scene: number, patch: Partial<Omit<SceneEnvironment, 'authored_lighting'>>, lease?: EditLease) {
    await write({ documentId: scene, kind: 'environment' }, lease, (api, edit) =>
      api.scene(scene).properties.environment.set(patch, edit.operationId))
    return corona.sceneEnvironment(scene)
  },

  // Project only displayed fields to avoid retaining handles on repeated refreshes.
  async listActors(scene: number): Promise<ActorSummary[]> {
    const api = await reflection.bind()
    const items = await api.scene(scene).properties.actors.get<Array<Omit<ActorSummary, 'asset'> & { asset_state: AssetState }>>(
      ['id', 'guid', 'name', 'visible', 'asset_state', 'transform', 'has_body'])
    return items.map(({ asset_state, ...actor }) => ({ ...actor, asset: asset_state }))
  },
  async createActor(scene: number, desc: ActorDesc, held?: EditLease) {
    const record = recordEdit
    const scope = { documentId: scene, kind: 'assets' } as const
    return write(scope, held, async (api, lease) => {
      const id = (await api.scene(scene).methods.create_actor<{ id: number }>({ operationId: lease.operationId, kwargs: { desc }, fields: ['id'] })).id
      record({ domain: 'scene', action: 'actor.create', target: { ...scope, objectId: id }, after: desc }, lease)
      return id
    })
  },
  async destroyActor(scene: number, actor: number) {
    const record = recordEdit
    const target = { documentId: scene, objectId: actor }
    await record.withActor(target, async lease => {
      const obj = (await reflection.bind()).actor(scene, actor)
      lease.check()
      await obj.methods.destroy({ operationId: lease.operationId })
      record({ domain: 'scene', action: 'actor.delete', target }, lease)
    })
  },
  async actorInfo(scene: number, actor: number): Promise<ActorInfo> {
    const obj = (await reflection.bind()).actor(scene, actor)
    const { asset_state, ...info } = await obj.read<Omit<ActorInfo, 'asset'> & { asset_state: AssetState }>(
      ['id', 'guid', 'name', 'visible', 'asset_state', 'transform', 'has_body', 'bounds', 'materials'])
    return { ...info, asset: asset_state }
  },
  async setMaterials(scene: number, actor: number, materials: MaterialState[], lease?: EditLease) {
    await write({ documentId: scene, objectId: actor, property: 'materials' }, lease, (api, edit) =>
      api.actor(scene, actor).properties.materials.set(materials, edit.operationId))
  },
  async animationState(scene: number, actor: number) {
    return (await reflection.bind()).actor(scene, actor).properties.animation.get<AnimationState>()
  },
  async playAnimation(scene: number, actor: number, clip: string, blendSeconds = 0.2, lease?: EditLease) {
    await write({ documentId: scene, objectId: actor, property: 'animation' }, lease, (api, edit) =>
      api.actor(scene, actor).methods.play_animation({ operationId: edit.operationId, args: [clip, blendSeconds] }))
  },
  async pauseAnimation(scene: number, actor: number, paused: boolean, lease?: EditLease) {
    await write({ documentId: scene, objectId: actor, property: 'animation' }, lease, (api, edit) =>
      api.actor(scene, actor).methods.pause_animation({ operationId: edit.operationId, args: [paused] }))
  },
  async stopAnimation(scene: number, actor: number, lease?: EditLease) {
    await write({ documentId: scene, objectId: actor, property: 'animation' }, lease, (api, edit) =>
      api.actor(scene, actor).methods.stop_animation({ operationId: edit.operationId }))
  },
  async setAnimationSpeed(scene: number, actor: number, speed: number, lease?: EditLease) {
    await write({ documentId: scene, objectId: actor, property: 'animation' }, lease, (api, edit) =>
      api.actor(scene, actor).methods.set_animation_speed({ operationId: edit.operationId, args: [speed] }))
  },
  async setAnimationLoop(scene: number, actor: number, loop: boolean, lease?: EditLease) {
    await write({ documentId: scene, objectId: actor, property: 'animation' }, lease, (api, edit) =>
      api.actor(scene, actor).methods.set_animation_loop({ operationId: edit.operationId, args: [loop] }))
  },

  async listCameras(scene: number) {
    return (await reflection.bind()).scene(scene).properties.cameras.get<CameraInfo[]>(
      ['id', 'active', 'pose', 'view', 'projection', 'vision'])
  },
  async createCamera(scene: number, desc: Record<string, unknown>) {
    const record = recordEdit
    const scope = { documentId: scene, kind: 'camera' } as const
    return write(scope, undefined, async (api, lease) => {
      const id = (await api.scene(scene).methods.create_camera<{ id: number }>({ operationId: lease.operationId, args: [desc], fields: ['id'] })).id
      record({ domain: 'scene', action: 'camera.create', target: { ...scope, objectId: id }, after: desc }, lease)
      return id
    })
  },
  async destroyCamera(scene: number, camera: number, lease?: EditLease) {
    await write({ documentId: scene, kind: 'camera' }, lease, (api, edit) =>
      api.camera(scene, camera).methods.destroy({ operationId: edit.operationId }))
  },
  async setCameraPose(scene: number, camera: number, pose: CameraInfo['pose'], lease?: EditLease) {
    await write({ documentId: scene, kind: 'camera', objectId: camera }, lease, (api, edit) =>
      api.camera(scene, camera).properties.pose.set(pose, edit.operationId))
  },
  async setCameraView(scene: number, camera: number, view: CameraInfo['view'], lease?: EditLease) {
    await write({ documentId: scene, kind: 'camera', objectId: camera }, lease, (api, edit) =>
      api.camera(scene, camera).properties.view.set(view, edit.operationId))
  },
  async setActiveCamera(scene: number, camera: number, lease?: EditLease) {
    await write({ documentId: scene, kind: 'camera' }, lease, (api, edit) =>
      api.camera(scene, camera).methods.activate({ operationId: edit.operationId }))
  },
  async setCameraVision(scene: number, camera: number, settings: Partial<VisionSettings>, lease?: EditLease) {
    await write({ documentId: scene, kind: 'camera', objectId: camera }, lease, (api, edit) =>
      api.camera(scene, camera).properties.vision.set(settings, edit.operationId))
  },

  // audio
  async playSound(scene: number, { source, ...desc }: SoundDesc, lease?: EditLease) {
    return write({ documentId: scene, kind: 'audio' }, lease, (api, edit) =>
      api.scene(scene).methods.play_sound<number | bigint>({ operationId: edit.operationId, args: [desc, source ?? 0] }))
  },
  async stopSound(scene: number, sound: number | bigint, lease?: EditLease) {
    return write({ documentId: scene, kind: 'audio' }, lease, (api, edit) =>
      api.scene(scene).methods.stop_sound({ operationId: edit.operationId, args: [sound] }))
  },
  async soundCount(scene: number) {
    const api = await reflection.bind()
    return api.scene(scene).properties.sound_count.get<number>()
  },

  async requestScreenshot(scene: number, desc: ScreenshotDesc) {
    return (await reflection.bind()).scene(scene).methods.request_screenshot<number | bigint>({ kwargs: { ...desc } })
  },
  async screenshotState(scene: number, screenshot: number | bigint) {
    return (await reflection.bind()).scene(scene).methods.screenshot_state<ScreenshotState>({ args: [screenshot] })
  },
  async importModel(scene: number, path: string, held?: EditLease) {
    const record = recordEdit
    const scope = { documentId: scene, kind: 'assets' } as const
    return write(scope, held, async (api, lease) => {
      const id = (await api.scene(scene).methods.import_model<{ id: number }>({ operationId: lease.operationId, args: [path], fields: ['id'] })).id
      record({ domain: 'asset', action: 'model.import', target: { ...scope, objectId: id },
        after: path.split(/[\\/]/).pop() }, lease)
      return id
    })
  },
  async modelState(scene: number, model: number) {
    return (await reflection.bind()).model(scene, model).properties.state.get<AssetState>()
  },
  async releaseModel(scene: number, model: number, lease?: EditLease) {
    const record = recordEdit
    const scope = { documentId: scene, kind: 'assets' } as const
    await write(scope, lease, async (api, edit) => {
      await api.model(scene, model).methods.release({ operationId: edit.operationId })
      record({ domain: 'asset', action: 'model.release', target: { ...scope, objectId: model } }, edit)
    })
  },
}

export type ImportOptions = {
  signal?: AbortSignal
  onProgress?: (stage: AssetState | 'creating') => void
}

/** Loading has no wall-clock deadline. The host loop advances the resource state. */
export async function waitForModel(
  scene: number, model: number, { signal, onProgress }: ImportOptions = {},
): Promise<AssetState> {
  signal?.throwIfAborted()
  return new Promise<AssetState>((resolve, reject) => {
    let previous: AssetState | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const abort = () => {
      clearTimeout(timer)
      reject(signal!.reason)
    }
    signal?.addEventListener('abort', abort, { once: true })
    async function poll() {
      try {
        const state = await corona.modelState(scene, model)
        signal?.throwIfAborted()
        if (state !== previous) onProgress?.(state)
        signal?.throwIfAborted()
        if (state === 'ready' || state === 'failed') {
          signal?.removeEventListener('abort', abort)
          resolve(state)
          return
        }
        if (state !== 'queued' && state !== 'loading') throw new Error('模型状态无效')
        previous = state
        timer = setTimeout(poll, 16)
      } catch (error) {
        signal?.removeEventListener('abort', abort)
        reject(error)
      }
    }
    void poll()
  })
}

/** Shared import path: import, wait for readiness, create the actor, release the temporary handle. */
export async function importModelAndCreateActor(
  scene: number,
  path: string,
  options: ImportOptions = {},
): Promise<number> {
  options.signal?.throwIfAborted()
  return recordEdit.withResource({ documentId: scene, kind: 'assets' }, async lease => {
    options.signal?.throwIfAborted()
    const model = await corona.importModel(scene, path, lease)
    try {
      const state = await waitForModel(scene, model, options)
      options.signal?.throwIfAborted()
      if (state !== 'ready') throw new Error('模型导入失败：' + state)
      const name = path.split(/[\\/]/).filter(Boolean).pop() ?? 'model'
      options.onProgress?.('creating')
      return await corona.createActor(scene, actorDescWithBody({ name, geometry: { model_id: model } }), lease)
    } finally {
      await corona.releaseModel(scene, model, lease)
    }
  }, options.signal)
}

export { on } from './reflection'

export const project = {
  create: (payload: { base_dir: string; dir_stem: string }) =>
    request('project.create', payload),
  current: (startup = false) => request('project.current', { startup }),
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
    lease?: EditLease,
  ) =>
    request<AnimationDefault>('project.actor_animation_set', {
      scene,
      actor_guid: actorGuid,
      leaseId: lease?.id,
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
