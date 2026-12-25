import { createApp, h, nextTick } from 'vue'
import { expect, it, vi } from 'vitest'
import './dev/mockNative'
import App from './App.vue'
import { corona, play, project, type SceneEnvironment } from './corona'

vi.mock('./components/StartPage.vue', () => ({
  default: {
    emits: ['opened'],
    setup(_: unknown, { emit }: { emit: (event: 'opened', scene: number, isProject?: boolean) => void }) {
      return () => [
        h('button', { onClick: () => emit('opened', 1) }, 'Open'),
        h('button', { class: 'import', onClick: () => emit('opened', 1, false) }, 'Import'),
      ]
    },
  },
}))

it('routes the panel menu to the current document and focuses the selected section', async () => {
  vi.useFakeTimers()
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App)
  const click = async (selector: string) => {
    host.querySelector<HTMLButtonElement>(selector)!.click()
    await nextTick()
  }
  const choose = async (title: string) => {
    await click('[data-action="panel-menu"]')
    const entries = Array.from(host.querySelectorAll<HTMLButtonElement>('.topbar__menu-item'))
    entries.find(entry => entry.textContent === title)!.click()
    await nextTick()
    expect(host.querySelector('.topbar__menu-pop')).toBeNull()
  }
  try {
    const url = location.href
    app.mount(host)
    await click('button')
    for (const [label, tab] of [['音频', 'audio'], ['资产', 'assets'], ['Actor', 'actor'],
      ['动画', 'animation'], ['相机', 'camera'], ['环境', 'environment']]) {
      await choose(label)
      const active = host.querySelector('.tabs__item.is-active')
      expect(active?.getAttribute('data-action')).toBe('tab-' + tab)
      expect(document.activeElement).toBe(active)
    }
    const field = (label: string) => host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!
    const toggle = '启用太阳与天空大气'
    await vi.advanceTimersByTimeAsync(0)
    expect(field(toggle).checked).toBe(true)
    field(toggle).click()
    await choose('相机')
    await choose('环境')
    expect(field(toggle).checked).toBe(false)
    expect(field('太阳强度').valueAsNumber).toBe(0)
    expect(field('天空强度').valueAsNumber).toBe(0)
    field(toggle).click()
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(0)
    expect(field(toggle).checked).toBe(true)
    expect(field('太阳强度').valueAsNumber).toBe(200)
    expect(field('天空强度').valueAsNumber).toBe(300)
    await choose('场景树')
    expect(document.activeElement).toBe(host.querySelector('[aria-label="场景树"]'))
    expect(location.href).toBe(url)
  } finally {
    app.unmount()
    host.remove()
    vi.useRealTimers()
  }
})

it('flushes the last environment value before saving, even before the next animation frame', async () => {
  vi.useFakeTimers()
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App)
  vi.spyOn(project, 'current').mockResolvedValue({ scene: 1, name: 'Test' })
  const save = vi.spyOn(project, 'save').mockResolvedValue({})
  let finish!: (state: SceneEnvironment) => void
  const update = vi.spyOn(corona, 'setSceneEnvironment').mockImplementation(() =>
    new Promise(resolve => { finish = resolve }))
  try {
    app.mount(host)
    host.querySelector('button')!.click()
    await nextTick()
    host.querySelector<HTMLButtonElement>('[data-action="tab-environment"]')!.click()
    await vi.advanceTimersByTimeAsync(0)
    const input = host.querySelector<HTMLInputElement>('[aria-label="天空强度滑块"]')!
    input.value = '460'
    input.dispatchEvent(new Event('input'))
    const button = Array.from(host.querySelectorAll('button')).find(b => b.textContent === '保存')!
    button.click()
    expect(update).toHaveBeenCalledWith(1, { sky_intensity: 460 })
    expect(save).not.toHaveBeenCalled()
    finish({ sun_direction: [1, 1, 1], sun_intensity: 200, sky_intensity: 460, authored_lighting: false })
    await vi.advanceTimersByTimeAsync(0)
    expect(save).toHaveBeenCalledOnce()
    expect(host.textContent).toContain('保存完成')
  } finally {
    app.unmount()
    host.remove()
    vi.restoreAllMocks()
    vi.useRealTimers()
  }
})

it('binds only the project scene across Play and returns to the start page on close', async () => {
  vi.useFakeTimers()
  const host = document.createElement('div')
  const app = createApp(App)
  const list = vi.spyOn(corona, 'listActors').mockResolvedValue([])
  const current = vi.spyOn(project, 'current').mockResolvedValue({ scene: 1, name: 'Test' })
  const close = vi.spyOn(project, 'close').mockResolvedValue({})
  const destroy = vi.spyOn(corona, 'destroyScene').mockResolvedValue(undefined)
  const state = vi.spyOn(play, 'state').mockResolvedValue({ active: false })
  const click = async (label: string) => {
    Array.from(host.querySelectorAll('button')).find(b => b.textContent === label)!.click()
    await vi.advanceTimersByTimeAsync(0)
  }
  try {
    app.mount(host)
    await click('Open')
    expect(list).toHaveBeenCalledWith(1)
    expect(host.querySelector('[title="新建场景"]')).toBeNull()
    expect(host.textContent).not.toContain('导入场景')
    state.mockResolvedValue({ active: true, state: 'playing', scene: 77 })
    await vi.advanceTimersByTimeAsync(500)
    expect(host.querySelector('.viewport__hint')).toBeNull()
    expect(host.textContent).not.toContain('正在恢复场景')
    current.mockResolvedValue({ scene: 22, name: 'Test' })
    state.mockResolvedValue({ active: false })
    await vi.advanceTimersByTimeAsync(500)
    expect(list).toHaveBeenLastCalledWith(22)
    expect(list).not.toHaveBeenCalledWith(77)
    await click('关闭')
    expect(close).toHaveBeenCalledOnce()
    expect(destroy).not.toHaveBeenCalled()
    await click('Import')
    await click('关闭')
    expect(destroy).toHaveBeenCalledWith(1)
    expect(close).toHaveBeenCalledOnce()
    expect(host.querySelector('.import')).not.toBeNull()
  } finally {
    app.unmount()
    vi.restoreAllMocks()
    vi.useRealTimers()
  }
})
