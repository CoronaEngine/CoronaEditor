import { createApp, nextTick, type App } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import AudioPanel from './AudioPanel.vue'
import MaterialPanel from './MaterialPanel.vue'
import AnimationPanel from './AnimationPanel.vue'
import { corona } from '../corona'
import { onEdit } from '../core/operations'

vi.mock('../corona', () => ({
  corona: {
    actorInfo: vi.fn(async () => ({ guid: 'box', materials: [
      { name: 'mat', roughness: 0.2, metallic: 0, base_color: [1, 1, 1, 1] },
    ] })),
    setMaterials: vi.fn(), soundCount: vi.fn(async () => 0),
    playSound: vi.fn(async () => 9007199254740993n), stopSound: vi.fn(),
    animationState: vi.fn(async () => ({
      clips: [{ id: 'idle', name: 'Idle', duration_seconds: 2 }], current_clip: 'idle',
      load_status: 'ready', time_seconds: 0, loop: false, speed_scale: 1,
    })),
    setAnimationLoop: vi.fn(), setAnimationSpeed: vi.fn(), playAnimation: vi.fn(),
  },
  project: { actorAnimationGet: vi.fn(async () => ({ clip: 'idle', loop: true, speed: 2 })) },
}))

let app: App
let stop: () => void
function mount(component: typeof AudioPanel | typeof MaterialPanel | typeof AnimationPanel) {
  const host = document.createElement('div')
  const seen = vi.fn()
  stop = onEdit(seen)
  app = createApp(component, { scene: 1, actor: 2 })
  app.mount(host)
  return { host, seen }
}

afterEach(() => { stop(); app.unmount(); vi.clearAllMocks() })

it('logs only accepted audio controls and omits the absolute path', async () => {
  const { host, seen } = mount(AudioPanel)
  const path = host.querySelector<HTMLInputElement>('input[type=text]')!
  path.value = 'D:/private/audio/click.wav'
  path.dispatchEvent(new Event('input'))
  const buttons = host.querySelectorAll('button')
  buttons[0].click()
  await vi.waitFor(() => expect(seen).toHaveBeenCalledOnce())
  expect(seen.mock.calls[0][0].after.path).toBe('click.wav')
  expect(seen.mock.calls[0][0].target.objectId).toBe('9007199254740993')
  buttons[1].click()
  await vi.waitFor(() => expect(seen).toHaveBeenCalledTimes(2))
  expect(seen.mock.calls[1][0].action).toBe('audio.stop')
})

it('keeps original material colors separate from edited form values', async () => {
  const { host, seen } = mount(MaterialPanel)
  await vi.waitFor(() => expect(host.querySelector('input')).not.toBeNull())
  const red = host.querySelector<HTMLInputElement>('input')!
  red.value = '0.4'
  red.dispatchEvent(new Event('input'))
  red.dispatchEvent(new Event('change'))
  await vi.waitFor(() => expect(seen).toHaveBeenCalledOnce())
  const edit = seen.mock.calls[0][0]
  expect(edit.before[0].base_color[0]).toBe(1)
  expect(edit.after[0].base_color[0]).toBe(0.4)
})

it('refuses a concurrent change on the same material channel before writing', async () => {
  const { host, seen } = mount(MaterialPanel)
  await vi.waitFor(() => expect(host.querySelector('input')).not.toBeNull())
  const latest = await corona.actorInfo(1, 2)
  latest.materials![0].base_color![0] = 0.2
  vi.mocked(corona.actorInfo).mockResolvedValueOnce(latest)
  const red = host.querySelector<HTMLInputElement>('input')!
  red.value = '0.4'
  red.dispatchEvent(new Event('input'))
  red.dispatchEvent(new Event('change'))
  await vi.waitFor(() => expect(seen).toHaveBeenCalledOnce())
  expect(seen.mock.calls[0][0].action).toBe('material.conflict')
  expect(corona.setMaterials).not.toHaveBeenCalled()
})

it('keeps only the successful part of an interrupted animation command', async () => {
  vi.mocked(corona.setAnimationSpeed).mockRejectedValueOnce(Error('unavailable'))
  const { host, seen } = mount(AnimationPanel)
  await vi.waitFor(() => expect(host.querySelector<HTMLButtonElement>('button.btn--primary')?.disabled).toBe(false))
  await nextTick()
  host.querySelector<HTMLButtonElement>('button.btn--primary')!.click()
  await vi.waitFor(() => expect(seen).toHaveBeenCalledOnce())
  expect(seen.mock.calls[0][0].action).toBe('animation.loop')
  expect(corona.playAnimation).not.toHaveBeenCalled()
})
