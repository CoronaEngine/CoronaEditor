import { createApp, h, nextTick } from 'vue'
import { expect, it, vi } from 'vitest'
import './dev/mockNative'
import App from './App.vue'

vi.mock('./components/StartPage.vue', () => ({
  default: {
    emits: ['opened'],
    setup(_: unknown, { emit }: { emit: (event: 'opened', scene: number) => void }) {
      return () => h('button', { onClick: () => emit('opened', 1) }, 'Open')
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
      ['动画', 'animation'], ['相机', 'camera']]) {
      await choose(label)
      const active = host.querySelector('.tabs__item.is-active')
      expect(active?.getAttribute('data-action')).toBe('tab-' + tab)
      expect(document.activeElement).toBe(active)
    }
    await choose('场景树')
    expect(document.activeElement).toBe(host.querySelector('[aria-label="场景树"]'))
    expect(location.href).toBe(url)
  } finally {
    app.unmount()
    host.remove()
    vi.useRealTimers()
  }
})
