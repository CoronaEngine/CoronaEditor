import { createApp, h, nextTick, ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { corona, type SceneEnvironment } from '../corona'
import EnvironmentPanel from './EnvironmentPanel.vue'

vi.mock('../corona', () => ({
  corona: { sceneEnvironment: vi.fn(), setSceneEnvironment: vi.fn() },
}))

const read = vi.mocked(corona.sceneEnvironment)
const write = vi.mocked(corona.setSceneEnvironment)
const toggle = '启用太阳与天空大气'
let state: SceneEnvironment
let app: ReturnType<typeof createApp>

beforeEach(() => {
  state = { sun_direction: [1, 1, 1], sun_intensity: 120, sky_intensity: 345, authored_lighting: false }
  read.mockResolvedValue(state)
  write.mockImplementation(async (_, patch) => (state = { ...state, ...patch }))
})

afterEach(() => {
  app.unmount()
  document.body.replaceChildren()
  vi.resetAllMocks()
})

async function mount() {
  const scene = ref(1)
  const panel = ref<InstanceType<typeof EnvironmentPanel>>()
  const changed = vi.fn()
  const host = document.createElement('div')
  document.body.append(host)
  app = createApp(() => h(EnvironmentPanel, { scene: scene.value, ref: panel, onChanged: changed }))
  app.mount(host)
  await Promise.resolve()
  await nextTick()
  const field = (label: string) => host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!
  const input = (label: string, value: number | string) => {
    const node = field(label)
    node.value = String(value)
    node.dispatchEvent(new Event('input'))
  }
  return { host, panel, scene, changed, field, input, flush: () => panel.value!.flush() }
}

it('uses one switch and one write per toggle to disable and restore both lights together', async () => {
  const { host, field, input, flush } = await mount()
  expect(host.querySelectorAll('input[type="checkbox"]')).toHaveLength(1)
  expect(field(toggle).checked).toBe(true)
  expect(field('方位角').valueAsNumber).toBeCloseTo(45)
  expect(field('高度角').valueAsNumber).toBeCloseTo(35.26)
  input('天空强度', 1234.5)
  await flush()
  write.mockClear()
  field(toggle).click()
  await flush()
  expect(write).toHaveBeenCalledTimes(1)
  expect(write).toHaveBeenCalledWith(1, { sun_intensity: 0, sky_intensity: 0 })
  expect(field(toggle).checked).toBe(false)
  expect(field('太阳强度').valueAsNumber).toBe(0)
  expect(field('天空强度').valueAsNumber).toBe(0)
  const controls = Array.from(host.querySelectorAll<HTMLInputElement>('input[type="range"], input[type="number"]'))
  expect(controls).toHaveLength(8)
  for (const control of controls) expect(control.disabled).toBe(true)
  field(toggle).click()
  await flush()
  expect(write).toHaveBeenCalledTimes(2)
  expect(write).toHaveBeenLastCalledWith(1, { sun_intensity: 120, sky_intensity: 1234.5 })
  expect(field(toggle).checked).toBe(true)
  for (const control of controls) expect(control.disabled).toBe(false)
  input('太阳强度', '')
  field('太阳强度').dispatchEvent(new Event('change'))
  expect(field('太阳强度').valueAsNumber).toBe(120)
})

it('keeps the last drag when switching off and ignores trailing input until switched on', async () => {
  const { field, input, flush } = await mount()
  input('方位角滑块', 0)
  input('高度角滑块', 0)
  input('太阳强度滑块', 480)
  field(toggle).click()
  await flush()
  expect(write).toHaveBeenCalledWith(1, { sun_direction: [0, 0, 1], sun_intensity: 0, sky_intensity: 0 })
  input('太阳强度滑块', 495)
  await flush()
  expect(write).toHaveBeenCalledTimes(1)
  field(toggle).click()
  await flush()
  expect(state).toMatchObject({ sun_direction: [0, 0, 1], sun_intensity: 480, sky_intensity: 345 })
})

it('updates the common sun direction live with the direct light disabled, coalescing a slow drag', async () => {
  state.sun_intensity = 0
  let finish!: (state: SceneEnvironment) => void
  write.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const { input, changed, field, flush, panel } = await mount()
  expect(field(toggle).checked).toBe(true)
  input('方位角滑块', 30)
  input('方位角滑块', 60)
  input('高度角', 0)
  expect(panel.value!.pending).toBe(true)
  await new Promise(requestAnimationFrame)
  expect(write).toHaveBeenCalledTimes(1)
  const first = write.mock.calls[0][1]
  expect(first.sun_direction![0]).toBeCloseTo(Math.sqrt(3) / 2)
  expect(first.sun_direction![2]).toBeCloseTo(0.5)
  input('方位角', 90)
  input('高度角滑块', -30)
  input('天空强度滑块', 400)
  const saving = flush()
  expect(write).toHaveBeenCalledTimes(1)
  finish({ ...state, ...first })
  await expect(saving).resolves.toBe(true)
  expect(write).toHaveBeenCalledTimes(2)
  expect(changed).toHaveBeenCalledTimes(2)
  expect(state.sun_direction[0]).toBeCloseTo(Math.sqrt(3) / 2)
  expect(state.sun_direction[1]).toBeCloseTo(-0.5)
  expect(state.sun_direction[2]).toBeCloseTo(0)
  expect(state.sky_intensity).toBe(400)
  expect(state.sun_intensity).toBe(0)
  expect(field('方位角').valueAsNumber).toBe(90)
  expect(panel.value!.pending).toBe(false)
})

it('rolls back a rejected write without marking the scene dirty', async () => {
  const { host, field, input, changed, flush } = await mount()
  write.mockRejectedValueOnce(Error('unavailable'))
  input('天空强度', 80)
  await expect(flush()).resolves.toBe(false)
  expect(host.textContent).toContain('unavailable')
  expect(field('天空强度').valueAsNumber).toBe(345)
  expect(changed).not.toHaveBeenCalled()
  input('天空强度', 99)
  await expect(flush()).resolves.toBe(true)
  expect(host.querySelector('.banner')).toBeNull()
  expect(changed).toHaveBeenCalledOnce()
})

it('sends the trailing value to the original scene and protects imported lighting', async () => {
  const { host, input, scene } = await mount()
  input('太阳强度滑块', 450)
  read.mockResolvedValueOnce({ ...state, authored_lighting: true })
  scene.value = 2
  await nextTick()
  await nextTick()
  expect(write).toHaveBeenCalledWith(1, { sun_intensity: 450 })
  expect(host.textContent).toContain('导入的光照')
  expect(host.querySelector('input')).toBeNull()
})

it('does not apply late responses or remembered strengths to a different scene', async () => {
  let finish!: (value: SceneEnvironment) => void
  write.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const { field, input, scene, changed, flush } = await mount()
  input('太阳强度', 800)
  const inFlight = flush()
  read.mockResolvedValueOnce({ ...state, sun_intensity: 0, sky_intensity: 0 })
  scene.value = 2
  await nextTick()
  finish({ ...state, sun_intensity: 800 })
  await inFlight
  expect(changed).not.toHaveBeenCalled()
  expect(field(toggle).checked).toBe(false)
  field(toggle).click()
  await flush()
  expect(write).toHaveBeenLastCalledWith(2, { sun_intensity: 200, sky_intensity: 300 })
})
