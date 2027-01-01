import { createApp, h, nextTick } from 'vue'
import { expect, it, vi } from 'vitest'
import './dev/mockNative'
import App from './App.vue'
import * as events from './reflection'
import { corona, play, project, type SceneEnvironment } from './corona'

vi.mock('./components/NodeCanvas.vue', () => ({
  default: {
    props: ['graph'],
    setup(props: { graph: unknown }, { expose }: { expose: (api: object) => void }) {
      expose({ serialize: () => props.graph, selectedIds: () => [] })
      return () => null
    },
  },
}))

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
    await vi.advanceTimersByTimeAsync(0)
    expect(update).toHaveBeenCalledWith(1, { sky_intensity: 460 },
      expect.objectContaining({ target: { documentId: 1, kind: 'environment' } }))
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

it('guides an accepted actor edit and keeps the tutorial across mode switches', async () => {
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App)
  const button = (action: string) => host.querySelector<HTMLButtonElement>('[data-action="' + action + '"]')!
  const panel = () => host.querySelector<HTMLElement>('[aria-label="教学任务"]')!
  try {
    const api = app.mount(host) as InstanceType<typeof App>
    expect(api.readAgentContext()).toBeNull()
    host.querySelector('button')!.click()
    await nextTick()
    button('tutorial').click()
    await nextTick()
    expect(panel().textContent).toContain('新建一个物体')
    button('locate-lesson').click()
    await vi.waitFor(() => expect(button('new-actor').hasAttribute('data-edu-highlight')).toBe(true))
    button('new-actor').click()
    await vi.waitFor(() => expect(panel().querySelector('h3')?.textContent).toContain('位置 X'))
    await vi.waitFor(() => expect(host.querySelector('[data-path="transform.position.0"]')).not.toBeNull())
    button('locate-lesson').click()
    const x = host.querySelector<HTMLInputElement>('[data-path="transform.position.0"]')!
    await vi.waitFor(() => expect(document.activeElement).toBe(x))
    x.value = '1'
    x.dispatchEvent(new Event('change'))
    await vi.waitFor(() => expect(panel().querySelector('h3')?.textContent).toContain('蓝图'))
    button('mode-ui').click()
    await nextTick()
    expect(panel().textContent).toContain('2 / 5')
    const snapshot = api.readAgentContext()!
    expect(snapshot.task?.lessonId).toBe('blueprint.create')
    expect(snapshot.task?.completed).toEqual(['actor.create', 'actor.positionX'])
    expect(snapshot.recent.some(edit => edit.action === 'property.update')).toBe(true)
    expect(snapshot.recent[0]).not.toHaveProperty('after')
    snapshot.task!.completed.length = 0
    expect(api.readAgentContext()!.task?.completed).toHaveLength(2)
    button('tutorial').click()
    await nextTick()
    expect(host.querySelector('[data-edu-highlight]')).toBeNull()
  } finally {
    app.unmount()
    host.remove()
  }
})

it('refreshes external UI saves and pins the shared agent undo to the exact transaction', async () => {
  const original = (window as unknown as { __mockEditorRequest: (name: string, payload: unknown) => unknown }).__mockEditorRequest
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App)
  let marker: unknown
  let loads = 0
  const rpc = vi.fn((name: string, payload: { edits?: unknown[]; domain?: string }) => {
    if (name === 'editor.session') return 'current'
    if (name === 'editor.record') {
      marker = { ...payload.edits?.[0] as object, id: 'local', source: 'user', clientId: 'tab', userId: 'alice' }
      return true
    }
    if (name === 'editor.recent') return payload.domain ? [marker] : [marker, {
      id: 'remote', domain: 'ui', action: 'save', source: 'external-agent', status: 'success',
      userId: 'alice', clientId: 'agent-client', agentId: 'builder', transactionId: 'tx-1', target: {},
    }]
    if (name === 'editor.undo') return { transactionId: 'tx-1', files: ['ui/ui.json'] }
    if (name === 'ui.load') loads++
    return original(name, payload)
  })
  vi.stubGlobal('__mockEditorRequest', rpc)
  try {
    app.mount(host)
    host.querySelector('button')!.click()
    await vi.waitFor(() => expect(loads).toBe(2), { timeout: 2500 })
    const undo = host.querySelector<HTMLButtonElement>('[data-action=undo-agent]')!
    expect(undo.textContent).toContain('builder')
    undo.click()
    await vi.waitFor(() => expect(rpc).toHaveBeenCalledWith('editor.undo',
      { session: 'current', transactionId: 'tx-1' }))
    expect(host.querySelector('[data-action=undo-agent]')).toBeNull()
  } finally {
    app.unmount()
    host.remove()
    vi.unstubAllGlobals()
  }
})

it('commits dirty UI and blueprint together and reopens the saved course step', async () => {
  const original = (window as unknown as { __mockEditorRequest: (name: string, payload: unknown) => unknown }).__mockEditorRequest
  const host = document.body.appendChild(document.createElement('div'))
  type Row = { domain: string; action: string; id?: string; revision?: string }
  const rows: Row[] = []
  const rpc = vi.fn((name: string, payload: { edits?: Row[]; domain?: string }) => {
    if (name === 'project.current') return { project_path: 'TestArchive', scene: 1, name: 'Demo' }
    if (name === 'editor.session') return 'current'
    if (name === 'editor.lease') return { leaseId: 'actor-create', ttl: 30 }
    if (name === 'editor.record') {
      for (const edit of payload.edits ?? []) rows.push(Object.assign({}, edit,
        { id: String(rows.length), source: 'user', status: 'success', clientId: 'tab', userId: 'alice' }))
      return true
    }
    if (name === 'editor.recent') return rows.filter(row => !payload.domain || row.domain === payload.domain)
    if (name === 'editor.commit') return { transactionId: 'tx', results: [
      { saved: true, revision: 'u2' }, { id: payload.edits![1].id, updated_at: 12, revision: 'b2' },
    ] }
    const result = original(name, payload)
    if (name === 'ui.load') return { ...result as object, revision: 'u1', session: 'current' }
    if (name === 'blueprint.get') return { ...result as object, revision: 'b1' }
    return result
  })
  vi.stubGlobal('__mockEditorRequest', rpc)
  let app = createApp(App)
  const click = (action: string) => host.querySelector<HTMLButtonElement>('[data-action="' + action + '"]')!.click()
  const open = async () => {
    sessionStorage.setItem('corona.mode', 'scene')
    app.mount(host)
    host.querySelector('button')!.click()
    await nextTick()
    click('tutorial')
    await nextTick()
  }
  try {
    await open()
    click('new-actor')
    await vi.waitFor(() => expect(rows.some(r => r.action === 'edu.progress')).toBe(true))
    app.unmount()
    localStorage.clear()
    app = createApp(App)
    await open()
    await vi.waitFor(() => expect(host.querySelector('.lessons h3')?.textContent).toContain('位置 X'))
    click('mode-ui')
    await nextTick()
    click('add-box')
    await nextTick()
    click('mode-blueprint')
    await vi.waitFor(() => expect(host.querySelector('[data-action="new-blueprint"]')).not.toBeNull(), { timeout: 4000 })
    click('new-blueprint')
    await vi.waitFor(() => expect(host.querySelector('.bp__name')).not.toBeNull())
    const name = host.querySelector<HTMLInputElement>('.bp__name')!
    name.value = 'Combined'
    name.dispatchEvent(new Event('input'))
    name.dispatchEvent(new Event('change'))
    await nextTick()
    rpc.mockClear()
    host.querySelector<HTMLButtonElement>('.topbar__saveall')!.click()
    await vi.waitFor(() => expect(rpc).toHaveBeenCalledWith('editor.commit', {
      session: 'current', edits: [
        expect.objectContaining({ method: 'ui.save', revision: 'u1' }),
        expect.objectContaining({ method: 'blueprint.save', revision: 'b1', name: 'Combined' }),
      ],
    }))
    expect(rpc.mock.calls.filter(([method]) => ['editor.commit', 'ui.save', 'blueprint.save'].includes(method))).toHaveLength(1)
  } finally {
    app.unmount()
    host.remove()
    vi.unstubAllGlobals()
    localStorage.clear()
    sessionStorage.removeItem('corona.mode')
  }
})

it('previews a lesson change, detects edits during review, and undoes the approved task', async () => {
  sessionStorage.setItem('corona.mode', 'scene')
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App)
  const click = (action: string) => host.querySelector<HTMLButtonElement>('[data-action="' + action + '"]')!.click()
  const approve = async () => {
    await vi.waitFor(() => expect(host.querySelector('dialog')?.textContent).toContain('确认执行'))
    host.querySelector<HTMLButtonElement>('dialog .btn--primary')!.click()
  }
  try {
    const api = app.mount(host) as InstanceType<typeof App>
    host.querySelector('button')!.click()
    await nextTick()
    click('tutorial')
    await nextTick()
    click('new-actor')
    await vi.waitFor(() => expect(host.querySelector('[data-action="demo-lesson"]')).not.toBeNull())
    const state = api.readAgentContext()!
    const actor = state.actor!
    const info = () => corona.actorInfo(1, actor.id)
    click('demo-lesson')
    await vi.waitFor(() => expect(host.querySelector('dialog')?.textContent).toContain('位置 X'))
    expect((await info()).transform.position![0]).toBe(0)
    host.querySelector<HTMLButtonElement>('dialog button[autofocus]')!.click()
    await vi.waitFor(() => expect(host.textContent).toContain('已取消任务'))
    expect((await info()).transform.position![0]).toBe(0)
    click('demo-lesson')
    await approve()
    await vi.waitFor(() => expect(host.textContent).toContain('演示完成'))
    expect((await info()).transform.position![0]).toBe(1)
    expect(api.readAgentContext()!.task?.completed).toEqual(['actor.create'])
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true }))
    await vi.waitFor(async () => expect((await info()).transform.position![0]).toBe(0))
    await vi.waitFor(() => expect(host.textContent).toContain('已撤销场景编辑'))
    const input = { id: 'agent-test', sceneId: 1, projectEpoch: state.projectEpoch, commands: [{
      kind: 'actor.set' as const, actor: actor.id, guid: actor.guid, property: 'visible' as const,
      expected: true, value: false,
    }] }
    const pending = api.runAgentTask(input)
    await vi.waitFor(() => expect(host.querySelector('dialog')).not.toBeNull())
    expect((await api.runAgentTask(input)).status).toBe('busy')
    const { reflection } = await import('./reflection')
    const property = (await reflection.bind()).actor(1, actor.id).properties.visible
    await property.set(false)
    await approve()
    expect((await pending).status).toBe('conflict')
    await property.set(true)
    const retry = api.runAgentTask(input)
    await approve()
    expect((await retry).status).toBe('applied')
    expect((await api.runAgentTask(input)).status).toBe('rejected')
  } finally {
    app.unmount()
    host.remove()
    sessionStorage.removeItem('corona.mode')
  }
})

it('keeps Stop available if the editor scene closes before Play replies', async () => {
  vi.useFakeTimers()
  const host = document.createElement('div')
  const app = createApp(App)
  const subscription = vi.spyOn(events, 'on')
  vi.spyOn(project, 'current').mockResolvedValue({ scene: 1, name: 'Test' })
  vi.spyOn(project, 'save').mockResolvedValue({})
  vi.spyOn(play, 'state').mockResolvedValue({ active: false })
  const start = vi.spyOn(play, 'start').mockImplementation(async () => {
    for (const [, notify] of subscription.mock.calls) {
      notify({ scene: 1, reset: true, closed: true, fields: [] })
    }
    return { active: true, state: 'starting' }
  })
  try {
    app.mount(host)
    host.querySelector('button')!.click()
    await vi.advanceTimersByTimeAsync(0)
    host.querySelector<HTMLButtonElement>('[data-action="play-start"]')!.click()
    await vi.advanceTimersByTimeAsync(0)
    expect(start).toHaveBeenCalledOnce()
    expect(host.querySelector<HTMLButtonElement>('[data-action="play-stop"]')?.disabled).toBe(false)
  } finally {
    app.unmount()
    vi.restoreAllMocks()
    vi.useRealTimers()
  }
})
