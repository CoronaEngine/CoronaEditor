/*
 * 仅开发用的假桥接。
 *
 * dev/preview.html 在普通浏览器里先加载本模块，再加载正式入口；这样没有引擎也能
 * 渲染出真实界面（截图、点测用）。生产入口 index.html 不引用本文件。
 *
 * 查询参数：
 *   ?mock=1          写入一份示例蓝图文档（localStorage）
 *   ?auto=1          自动点击「创建并进入」，省去手动进入编辑器
 *   ?mode=blueprint  进入后直接切到蓝图模式
 *   ?mode=blueprint&compile=1  再点一次「编译预览」，让底部代码面板展开
 */
import type { BlueprintGraph } from '../blueprint/types'
import { createNode } from '../blueprint/nodes/graph'

type Vec3 = [number, number, number]

interface MockTransform {
  position: Vec3
  rotation: { pitch: number; yaw: number; roll: number }
  scale: Vec3
}

type AssetState = 'queued' | 'loading' | 'ready' | 'failed'

interface MockMechanics {
  body: 'static' | 'dynamic' | 'phantom' | 'kinematic'
  mass: number
  restitution: number
  damping: number
  lock_linear: [boolean, boolean, boolean]
  lock_angular: [boolean, boolean, boolean]
}

interface MockMaterial {
  name: string
  base_color: [number, number, number, number]
  metallic: number
  roughness: number
}

interface MockActor {
  id: number
  guid: string
  name: string
  visible: boolean
  asset: AssetState
  transform: MockTransform
  bounds: { min: Vec3; max: Vec3 }
  materials: MockMaterial[]
  mechanics: MockMechanics
  footBone: string
}

interface MockCamera {
  id: number
  active: boolean
  pose: { position: Vec3; forward: Vec3; world_up: Vec3; fov: number }
  view: { open: boolean; width: number; height: number }
  vision: { render_mode: string; denoiser: string; denoise: boolean }
}

type Handler = (...args: unknown[]) => unknown

const params = new URLSearchParams(window.location.search)

function transform(position: Vec3 = [0, 0, 0]): MockTransform {
  return {
    position: [...position] as Vec3,
    rotation: { pitch: 0, yaw: 0, roll: 0 },
    scale: [1, 1, 1],
  }
}

function mechanics(): MockMechanics {
  return {
    body: 'dynamic',
    mass: 1,
    restitution: 0.8,
    damping: 0.99,
    lock_linear: [false, false, false],
    lock_angular: [false, false, false],
  }
}

function actor(
  id: number,
  name: string,
  asset: AssetState,
  position: Vec3,
  materials: MockMaterial[] = [],
): MockActor {
  return {
    id,
    guid: `mock-actor-${id}`,
    name,
    visible: true,
    asset,
    transform: transform(position),
    bounds: { min: [-0.5, -0.6, -0.4], max: [0.5, 0.9, 0.4] },
    materials,
    mechanics: mechanics(),
    footBone: '',
  }
}

const scenes = [{ id: 1, name: 'main', enabled: true, simulation: false }]
const actorMap = new Map<number, MockActor>()
actorMap.set(1, actor(1, 'Wolf', 'ready', [0.6, 0, -0.4], [
  { name: 'body', base_color: [0.72, 0.68, 0.62, 1], metallic: 0, roughness: 0.65 },
  { name: 'eyes', base_color: [0.1, 0.1, 0.12, 1], metallic: 0.2, roughness: 0.3 },
]))
actorMap.set(2, actor(2, 'Ground', 'ready', [0, -0.6, 0]))
actorMap.set(3, actor(3, 'Cube', 'loading', [-1.4, 0.8, 0.7]))

let nextActorId = 4
let nextCameraId = 2
let nextModelId = 1
let nextSoundId = 1
let nextShotId = 1
let nextSignalId = 1
let projectName = ''

const cameraMap = new Map<number, MockCamera>()
cameraMap.set(1, {
  id: 1,
  active: true,
  pose: { position: [2.5, 1.5, -3.5], forward: [-0.5, -0.25, 1], world_up: [0, 1, 0], fov: 60 },
  view: { open: true, width: 1280, height: 720 },
  vision: { render_mode: 'path_tracing', denoiser: 'scene', denoise: false },
})

const sounds = new Set<number>()
const shotStates = new Map<number, { done: boolean; ok: boolean; status: string; path: string }>()
const signalResults: Array<{ id: number; ok: boolean; json: string }> = []

interface MockBlueprint {
  id: string
  name: string
  updated_at: number
  graph: unknown
  variables: unknown[]
}

const blueprints = new Map<string, MockBlueprint>()

function emit(name: string, payload: unknown): void {
  const bridge = window as unknown as { __coronaEmit?: (n: string, p: unknown) => void }
  bridge.__coronaEmit?.(name, payload)
}

function summary(item: MockActor): Record<string, unknown> {
  return {
    id: item.id,
    guid: item.guid,
    name: item.name,
    visible: item.visible,
    asset: item.asset,
    transform: item.transform,
  }
}

function cameraInfo(item: MockCamera): Record<string, unknown> {
  return {
    id: item.id,
    active: item.active,
    pose: item.pose,
    view: item.view,
    projection: { near_plane: 0.1, far_plane: 1000, mirrored: false },
  }
}

/** 蓝图示例：事件 → 设置位置 → 打印日志，用真实节点定义生成，保证结构检查通过。 */
function seedBlueprints(): void {
  const nodes = [
    createNode('on_start', { x: 80, y: 120 }, 'mock-n1'),
    createNode('set_position', { x: 380, y: 96 }, 'mock-n2'),
    createNode('log', { x: 380, y: 250 }, 'mock-n3'),
  ]
  const graph: BlueprintGraph = {
    version: 1,
    nodes: nodes.filter((node): node is NonNullable<typeof node> => node !== null),
    edges: [
      { id: 'mock-e1', source: 'mock-n1', sourcePort: 'then', target: 'mock-n2', targetPort: 'exec' },
      { id: 'mock-e2', source: 'mock-n2', sourcePort: 'then', target: 'mock-n3', targetPort: 'exec' },
    ],
  }
  const document = {
    id: 'mock-bp-1',
    name: 'Wolf 行走',
    scene: 1,
    updated_at: Date.now(),
    graph,
  }
  try {
    window.localStorage.setItem('corona.blueprints.v2', JSON.stringify({ '1': [document] }))
  } catch {
    // 隐私模式下写不进去，蓝图页会显示「只读/无文档」，不影响其它截图。
  }
}

const bridge: Record<string, Handler> = {
  'engine.info': () => ({ version: '0.0.0-mock', initialized: true, should_exit: false }),

  'scene.list': () => scenes.map((scene) => ({ ...scene })),
  'scene.create': (name) => {
    const id = scenes.length + 1
    scenes.push({ id, name: String(name), enabled: true, simulation: false })
    return id
  },
  'scene.destroy': (id) => {
    const index = scenes.findIndex((scene) => scene.id === id)
    if (index >= 0) scenes.splice(index, 1)
  },
  'scene.info': (id) => {
    const list = [...actorMap.values()]
    return {
      ...(scenes.find((scene) => scene.id === id) ?? scenes[0]),
      assets: {
        ready: list.filter((item) => item.asset === 'ready').length,
        loading: list.filter((item) => item.asset === 'loading').length,
        failed: list.filter((item) => item.asset === 'failed').length,
      },
      actors: list.length,
      cameras: cameraMap.size,
    }
  },
  'scene.set_enabled': () => undefined,

  'actor.list': () => [...actorMap.values()].map(summary),
  'actor.create': (_scene, desc) => {
    const value = (desc ?? {}) as { name?: string; transform?: Partial<MockTransform> }
    const id = nextActorId++
    const created = actor(id, value.name ?? `actor ${id}`, 'ready', [0, 0, 0])
    if (value.transform?.position) created.transform.position = [...value.transform.position] as Vec3
    actorMap.set(id, created)
    return id
  },
  'actor.destroy': (_scene, id) => {
    actorMap.delete(Number(id))
  },
  'actor.info': (_scene, id) => {
    const item = actorMap.get(Number(id))
    if (!item) throw new Error(`actor ${String(id)} not found`)
    return { ...summary(item), bounds: item.bounds, materials: item.materials }
  },
  'actor.set_transform': (_scene, id, value) => {
    const item = actorMap.get(Number(id))
    if (!item) return
    const next = value as Partial<MockTransform>
    if (next.position) item.transform.position = [...next.position] as Vec3
    if (next.rotation) item.transform.rotation = { ...item.transform.rotation, ...next.rotation }
    if (next.scale) item.transform.scale = [...next.scale] as Vec3
  },
  'actor.set_visible': (_scene, id, visible) => {
    const item = actorMap.get(Number(id))
    if (item) item.visible = Boolean(visible)
  },
  'actor.set_name': (_scene, id, name) => {
    const item = actorMap.get(Number(id))
    if (item) item.name = String(name)
  },
  'actor.set_materials': (_scene, id, materials) => {
    const item = actorMap.get(Number(id))
    if (item) item.materials = (materials as MockMaterial[]) ?? []
  },
  'actor.mechanics': (_scene, id) => actorMap.get(Number(id))?.mechanics ?? mechanics(),
  'actor.set_mechanics': (_scene, id, value) => {
    const item = actorMap.get(Number(id))
    if (item) item.mechanics = value as MockMechanics
  },
  'actor.set_foot_plant': (_scene, id, bone) => {
    const item = actorMap.get(Number(id))
    if (item) item.footBone = String(bone)
  },
  'actor.clear_foot_plant': (_scene, id) => {
    const item = actorMap.get(Number(id))
    if (item) item.footBone = ''
  },
  'actor.move': () => undefined,
  'actor.move_state': (_scene, id) => ({
    valid: true,
    status: 'ok',
    grounded: true,
    ceiling: false,
    collided: false,
    position: actorMap.get(Number(id))?.transform.position ?? [0, 0, 0],
    normal: [0, 1, 0],
    rotation: [0, 0, 0],
  }),

  'camera.list': () => [...cameraMap.values()].map(cameraInfo),
  'camera.create': (_scene, desc) => {
    const value = (desc ?? {}) as {
      pose?: Partial<MockCamera['pose']>
      view?: Partial<MockCamera['view']>
    }
    const id = nextCameraId++
    cameraMap.set(id, {
      id,
      active: false,
      pose: {
        position: value.pose?.position ?? [2.5, 1.5, -3.5],
        forward: value.pose?.forward ?? [0, 0, 1],
        world_up: [0, 1, 0],
        fov: value.pose?.fov ?? 60,
      },
      view: { open: value.view?.open ?? true, width: value.view?.width ?? 1280, height: value.view?.height ?? 720 },
      vision: { render_mode: 'path_tracing', denoiser: 'scene', denoise: false },
    })
    return id
  },
  'camera.set_pose': (_scene, id, pose) => {
    const item = cameraMap.get(Number(id))
    if (item) item.pose = { ...item.pose, ...(pose as Partial<MockCamera['pose']>) }
  },
  'camera.set_view': (_scene, id, view) => {
    const item = cameraMap.get(Number(id))
    if (item) item.view = { ...item.view, ...(view as Partial<MockCamera['view']>) }
  },
  'camera.set_active': (_scene, id) => {
    for (const item of cameraMap.values()) item.active = item.id === Number(id)
  },
  'camera.vision': (_scene, id) => cameraMap.get(Number(id))?.vision ?? {
    render_mode: 'path_tracing',
    denoiser: 'scene',
    denoise: false,
  },
  'camera.set_vision': (_scene, id, settings) => {
    const item = cameraMap.get(Number(id))
    if (item) item.vision = { ...item.vision, ...(settings as Partial<MockCamera['vision']>) }
  },

  'scene.play_sound': () => {
    const id = nextSoundId++
    sounds.add(id)
    return id
  },
  'scene.stop_sound': (_scene, id) => {
    sounds.delete(Number(id))
  },
  'scene.sound_count': () => sounds.size,

  'scene.request_screenshot': (_scene, desc) => {
    const id = nextShotId++
    const value = (desc ?? {}) as { path?: string }
    shotStates.set(id, { done: false, ok: true, status: 'pending', path: value.path ?? 'screenshot.png' })
    window.setTimeout(() => {
      shotStates.set(id, { done: true, ok: true, status: 'ok', path: value.path ?? 'screenshot.png' })
    }, 120)
    return id
  },
  'scene.screenshot_state': (_scene, id) =>
    shotStates.get(Number(id)) ?? { done: false, ok: false, status: 'unknown', path: '' },

  'model.import': () => nextModelId++,
  'model.state': () => 'ready',
  'model.release': () => undefined,

  'editor.create_panel': () => undefined,
  'editor.pick_path': () => {
    window.setTimeout(() => emit('editor.path', { path: null }), 0)
  },
  'editor.signal': (name, raw) => {
    const id = nextSignalId++
    const payload = raw ? (JSON.parse(String(raw)) as Record<string, unknown>) : {}
    let data: unknown = {}
    switch (name) {
      case 'project.create':
      case 'project.open':
        projectName = String(payload.dir_stem ?? payload.path ?? 'MyProject')
        data = { scene: 1, name: projectName, project_path: `CoronaProjects/${projectName}` }
        break
      case 'project.save':
        data = { name: projectName }
        break
      case 'project.import':
        data = { scene: 1, name: 'Imported', diagnostics: [] }
        break
      case 'project.current':
        data = projectName ? { name: projectName, scene: 1 } : null
        break
      case 'project.recent':
        data = []
        break
      case 'project.close':
        projectName = ''
        data = {}
        break
      case 'blueprint.list':
        data = {
          scene_id: 'mock',
          documents: [...blueprints.values()].map(({ id, name, updated_at }) => ({ id, name, updated_at })),
        }
        break
      case 'blueprint.get': {
        const found = blueprints.get(String(payload.id ?? ''))
        data = found ? { ...found, source: '', source_stale: false } : null
        break
      }
      case 'blueprint.save': {
        const id = String(payload.id ?? `bp-mock-${blueprints.size + 1}-000000`)
        const record: MockBlueprint = {
          id,
          name: String(payload.name ?? '蓝图'),
          updated_at: Date.now(),
          graph: payload.graph ?? { version: 1, nodes: [], edges: [] },
          variables: Array.isArray(payload.variables) ? payload.variables : [],
        }
        blueprints.set(id, record)
        data = { id, updated_at: record.updated_at, source_stale: false }
        break
      }
      case 'blueprint.delete':
        data = { deleted: blueprints.delete(String(payload.id ?? '')) }
        break
      case 'blueprint.render':
        data = {
          source: '# mock\nHANDLERS = {"start": [], "tick": [], "key_down": [], "key_up": []}\n',
          line_map: [],
          diagnostics: [],
          ok: true,
          handler_count: 0,
        }
        break
      default:
        data = {}
    }
    signalResults.push({ id, ok: true, json: JSON.stringify(data) })
    return id
  },
  'editor.results': () => {
    const drained = [...signalResults]
    signalResults.length = 0
    return drained
  },
}

/** 等某个元素出现再点它：启动页挂载、蓝图文档载入都有先后，硬编码延时不可靠。 */
function clickWhenReady(
  find: () => HTMLElement | null,
  done?: () => void,
  attempt = 0,
): void {
  const target = find()
  if (target) {
    target.click()
    done?.()
    return
  }
  if (attempt > 40) return
  window.setTimeout(() => clickWhenReady(find, done, attempt + 1), 100)
}

function install(): void {
  ;(window as unknown as { coronaNative?: Record<string, Handler> }).coronaNative = bridge
  if (params.get('mock') !== null) seedBlueprints()
  if (params.get('mode') === 'blueprint') {
    window.location.hash = '#blueprint'
  }
  if (params.get('auto') === null) return

  const startButton = () =>
    (document.querySelector('[data-action="start-create"]') as HTMLElement | null) ??
    (document.querySelector('.start-page button.primary') as HTMLElement | null) ??
    (document.querySelector('.start .btn-primary') as HTMLElement | null)

  const actorName = params.get('actor')
  const tab = params.get('tab')
  const wantCompile = params.get('mode') === 'blueprint' && params.get('compile') !== null

  const steps: Array<() => HTMLElement | null> = []
  if (actorName) {
    steps.push(() => {
      const rows = Array.from(document.querySelectorAll('.dock--left .row')) as HTMLElement[]
      return (
        rows.find(
          (row) => (row.querySelector('.row__name')?.textContent ?? '').trim() === actorName,
        ) ?? null
      )
    })
  }
  if (params.get('scenario') === 'drop') {
    // 模拟引擎侧删掉「当前选中的那个 Actor」：先选中（上一步），再删，然后点刷新。
    // 页面必须收敛选中态，不留下失效的 id。
    steps.push(() => {
      actorMap.delete(1)
      return document.querySelector('[title="刷新 Actor 列表"]')
    })
  }
  if (tab) steps.push(() => document.querySelector(`[data-action="tab-${tab}"]`))
  if (params.get('menu') !== null) {
    steps.push(() => document.querySelector('[data-action="panel-menu"]'))
  }
  if (wantCompile) steps.push(() => document.querySelector('[data-action="compile"]'))

  const runSteps = (index = 0): void => {
    if (index >= steps.length) return
    clickWhenReady(steps[index], () => runSteps(index + 1))
  }

  clickWhenReady(startButton, () => runSteps())
}

install()
