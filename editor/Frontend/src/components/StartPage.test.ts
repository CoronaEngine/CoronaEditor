import { createApp, nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  pickPath: vi.fn(),
  create: vi.fn(),
  current: vi.fn(),
  recent: vi.fn(),
  open: vi.fn(),
  importScene: vi.fn(),
  save: vi.fn(),
  close: vi.fn(),
}))

vi.mock('../corona', () => ({
  bridgeAvailable: true,
  pickPath: mocks.pickPath,
  project: {
    create: mocks.create,
    current: mocks.current,
    recent: mocks.recent,
    open: mocks.open,
    importScene: mocks.importScene,
    save: mocks.save,
    close: mocks.close,
  },
}))

import StartPage from './StartPage.vue'

const hosts: (() => void)[] = []

async function flush(): Promise<void> {
  for (let index = 0; index < 5; index += 1) {
    await Promise.resolve()
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

function mount(handlers: { onOpened?: (...args: unknown[]) => void } = {}): HTMLElement {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const app = createApp(StartPage, handlers)
  app.mount(host)
  hosts.push(() => { app.unmount(); host.remove() })
  return host
}

function action(host: HTMLElement, name: string): HTMLButtonElement {
  const button = host.querySelector<HTMLButtonElement>(`[data-action="${name}"]`)
  if (!button) throw new Error(`missing action ${name}`)
  return button
}

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset()
  vi.stubGlobal('__mockEditorRequest', vi.fn())
  mocks.current.mockResolvedValue(null)
  mocks.recent.mockResolvedValue([])
})

it('opens the CLI project using the normal editor project flow', async () => {
  const path = 'D:/Projects/客厅 1'
  mocks.current.mockResolvedValue({ startupPath: path })
  mocks.open.mockResolvedValue({ scene: 8, project_path: path })
  const onOpened = vi.fn()
  mount({ onOpened })
  await flush()
  expect(mocks.current).toHaveBeenCalledWith(true)
  expect(mocks.open).toHaveBeenCalledWith(path)
  expect(onOpened).toHaveBeenCalledWith(8, true)
  localStorage.removeItem('corona.recentProjects')
})

afterEach(() => {
  vi.unstubAllGlobals()
  while (hosts.length) hosts.pop()?.()
})

describe('StartPage', () => {
  it('opens an unsaved native scene without requesting any Python services', async () => {
    vi.stubGlobal('__mockEditorRequest', undefined)
    const { reflection } = await import('../reflection')
    const create = vi.fn().mockResolvedValue({ id: 37 })
    const bind = vi.spyOn(reflection, 'bind').mockResolvedValue({
      functions: { 'engine.create_scene': create },
    } as unknown as Awaited<ReturnType<typeof reflection.bind>>)
    try {
      const opened = vi.fn()
      const host = mount({ onOpened: opened })
      await flush()
      action(host, 'native-scene').click()
      await flush()
      expect(opened).toHaveBeenCalledWith(37, false)
      expect(mocks.current).not.toHaveBeenCalled()
      expect(mocks.recent).not.toHaveBeenCalled()
    } finally { bind.mockRestore() }
  })

  it('only resumes the active project until it has been closed', async () => {
    mocks.current.mockResolvedValue({ scene: 27, name: 'Existing' })
    const opened = vi.fn()
    const host = mount({ onOpened: opened })
    await flush()
    expect(action(host, 'start-open').disabled).toBe(true)
    expect(action(host, 'start-import').disabled).toBe(true)
    action(host, 'start-resume').click()
    expect(opened).toHaveBeenCalledWith(27)
  })

  it('opens a Corona project folder through the folder picker', async () => {
    mocks.pickPath.mockResolvedValue('D:\\projects\\MyProject_1')
    mocks.open.mockResolvedValue({ scene: 4, name: 'MyProject_1', project_path: 'D:\\projects\\MyProject_1' })
    const opened: unknown[][] = []
    const host = mount({ onOpened: (...args) => opened.push(args) })
    await flush()

    action(host, 'start-open').click()
    await flush()

    expect(mocks.pickPath).toHaveBeenCalledWith('打开项目文件夹', '', true)
    expect(mocks.open).toHaveBeenCalledWith('D:\\projects\\MyProject_1')
    expect(opened).toEqual([[4, true]])
  })

  it('imports an external project from a chosen scene file', async () => {
    mocks.pickPath.mockResolvedValue('E:\\桌面\\staircase\\scene_v3.xml')
    mocks.importScene.mockResolvedValue({
      scene: 9,
      archive_type: 'mitsuba',
      source_path: 'E:\\桌面\\staircase\\scene_v3.xml',
      diagnostics: [],
    })
    const opened: unknown[][] = []
    const host = mount({ onOpened: (...args) => opened.push(args) })
    await flush()

    action(host, 'start-import').click()
    await flush()

    expect(mocks.pickPath).toHaveBeenCalledWith('导入外部场景', '*.xml,*.pbrt,*.snapshot.json')
    expect(mocks.importScene).toHaveBeenCalledWith('E:\\桌面\\staircase\\scene_v3.xml')
    expect(opened).toEqual([[9, false]])
  })
})
