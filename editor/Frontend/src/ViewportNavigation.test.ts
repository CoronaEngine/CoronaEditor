import { createApp, h, nextTick } from 'vue'
import { expect, it, vi } from 'vitest'
import './dev/mockNative'
import App from './App.vue'
import { corona, type CameraInfo } from './corona'

vi.mock('./components/StartPage.vue', () => ({
  default: {
    emits: ['opened'],
    setup(_: unknown, { emit }: { emit: (event: 'opened', scene: number) => void }) {
      return () => h('button', { onClick: () => emit('opened', 1) }, 'Open')
    },
  },
}))

it('keeps A/D aligned with mouse look before and after switching the active projection', async () => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'setInterval', 'performance'] })
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App)
  const camera: CameraInfo = {
    id: 10, active: true, pose: { position: [0, 0, 0], forward: [0, 0, 1] }, view: {},
  }
  const list = vi.spyOn(corona, 'listCameras').mockResolvedValue([camera])
  const write = vi.spyOn(corona, 'setCameraPose').mockResolvedValue(undefined)
  const move = async (key: string) => {
    write.mockClear()
    window.dispatchEvent(new KeyboardEvent('keydown', { key }))
    await vi.advanceTimersByTimeAsync(32)
    window.dispatchEvent(new KeyboardEvent('keyup', { key }))
    return write.mock.calls.at(-1)![2] as CameraInfo['pose']
  }
  try {
    app.mount(host)
    host.querySelector('button')!.click()
    await nextTick()
    await vi.advanceTimersByTimeAsync(16)
    const viewport = host.querySelector('main.viewport')!
    const speed = host.querySelector<HTMLInputElement>('input[name="move-speed"]')!
    expect(speed.valueAsNumber).toBe(3.5)
    const setSpeed = async (value: string) => {
      speed.value = value
      speed.dispatchEvent(new Event('change'))
      await nextTick()
    }
    const normal = (await move('d')).position![0]
    await setSpeed('0.35')
    expect((await move('d')).position![0]).toBeCloseTo(normal / 10, 6)
    await setSpeed('-1')
    expect(speed.valueAsNumber).toBe(0.35)
    viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -1 }))
    await vi.advanceTimersByTimeAsync(16)
    expect(write.mock.calls.at(-1)![2].position).toEqual([
      expect.any(Number), 0, expect.closeTo(0.05, 6),
    ])
    for (const mirrored of [true, false]) {
      list.mockResolvedValue([{ ...camera, id: mirrored ? 11 : 10, projection: { mirrored } }])
      const sign = mirrored ? -1 : 1
      expect(Math.sign((await move('d')).position![0])).toBe(sign)
      expect(Math.sign((await move('a')).position![0])).toBe(-sign)
      viewport.dispatchEvent(new PointerEvent('pointerdown', { button: 2, clientX: 10 }))
      viewport.dispatchEvent(new PointerEvent('pointermove', { clientX: 16 }))
      viewport.dispatchEvent(new PointerEvent('pointerup'))
      // Starting a strafe before the next frame must preserve the final drag delta.
      const pose = await move('d')
      expect(Math.sign(pose.forward![0])).toBe(sign)
      expect(Math.sign(pose.position![0])).toBe(sign)
    }
  } finally {
    app.unmount()
    host.remove()
    vi.restoreAllMocks()
    vi.useRealTimers()
  }
})
