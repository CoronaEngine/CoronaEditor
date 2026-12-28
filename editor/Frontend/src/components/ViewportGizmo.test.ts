import { createApp, h, nextTick, ref } from 'vue'
import { expect, it, vi } from 'vitest'
import { reflection } from '../reflection'
import type { ActorSummary } from '../corona'
import ViewportGizmo from './ViewportGizmo.vue'

it('guides selection, toggles handles, and restores the gizmo when choosing a tool', async () => {
  const host = document.createElement('div')
  const actor = ref<ActorSummary>()
  const focus = vi.fn()
  const bind = vi.spyOn(reflection, 'bind').mockResolvedValue({
    actor: () => ({ read: async () => ({ guid: 'cube', bounds: { min: [1,-1,-1], max: [3,1,1] } }) }),
  } as never)
  const app = createApp(() => h(ViewportGizmo, {
    scene: 1, actor: actor.value, disabled: false, onFocus: focus,
    camera: { position: [0, 0, -5], forward: [0, 0, 1], up: [0, 1, 0], fov: 90 },
  }))
  const button = (selector: string) => host.querySelector<HTMLButtonElement>(selector)!
  try {
    app.mount(host)
    const toggle = button('[data-action="toggle-gizmo"]')
    const locate = button('[data-action="focus-gizmo"]')
    expect(host.textContent).toContain('左侧「层级」')
    expect(locate.disabled).toBe(true)
    actor.value = { id: 2, guid: 'cube', name: 'Cube', visible: true, asset: 'ready',
      transform: { position: [0, 0, 0], rotation: { pitch: 0, yaw: 0, roll: 0 }, scale: [1, 1, 1] } }
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(host.querySelector('[data-axis="X"]')).toBeTruthy()
    const x = () => Number(host.querySelector('.gizmo circle')?.getAttribute('cx'))
    expect(x()).toBeGreaterThan(window.innerWidth / 2)
    button('[data-action="gizmo-pivot"]').click()
    await nextTick()
    expect(x()).toBeCloseTo(window.innerWidth / 2)
    locate.click()
    expect(focus).toHaveBeenCalledOnce()
    toggle.click()
    await nextTick()
    expect(host.querySelector('[data-axis]')).toBeNull()
    button('[data-tool="rotate"]').click()
    await nextTick()
    expect(toggle.getAttribute('aria-pressed')).toBe('true')
    expect(host.textContent).toContain('彩色圆环')
    button('[data-tool="scale"]').click()
    await nextTick()
    expect(host.querySelector('[data-axis="XYZ"]')).toBeTruthy()
  } finally {
    app.unmount()
    bind.mockRestore()
  }
})
