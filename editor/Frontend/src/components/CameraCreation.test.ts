import { createApp, h, nextTick, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import '../dev/mockNative'
import { corona, project, type CameraInfo } from '../corona'
import { createViewportCamera } from '../ui/viewportCamera'
import CameraPanel from './CameraPanel.vue'
import ProjectBar from './ProjectBar.vue'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: Error) => void
  const promise = new Promise<T>((ok, fail) => { resolve = ok; reject = fail })
  return { promise, resolve, reject }
}

const camera = (id: number, active = false): CameraInfo => ({
  id, active, pose: { position: [id, 0, 0] }, view: {},
})

function viewport() {
  const create = vi.spyOn(corona, 'createCamera')
  const list = vi.spyOn(corona, 'listCameras').mockReturnValue([])
  const activate = vi.spyOn(corona, 'setActiveCamera').mockImplementation(() => {})
  const hooks = { read: vi.fn(), write: vi.fn(), created: vi.fn(), failed: vi.fn() }
  return { ...hooks, create, list, activate, view: createViewportCamera(hooks) }
}

afterEach(() => vi.restoreAllMocks())

it('uses the current horizontal projection at the start of each navigation gesture', async () => {
  const { view, list, create, read } = viewport()
  const mirrored = { ...camera(11, true), projection: { mirrored: true } }
  list.mockReturnValue([camera(10), mirrored])
  await view.select(1)
  expect(view.beginNavigation()).toBe(-1)
  list.mockReturnValue([camera(10, true), { ...mirrored, active: false }])
  expect(view.beginNavigation()).toBe(1)
  expect(read).toHaveBeenLastCalledWith(camera(10).pose)
  list.mockReturnValue([])
  expect(view.beginNavigation()).toBe(1)
  expect(create).not.toHaveBeenCalled()
})

it('accepts native Promises, synchronous IDs and thrown errors through one async facade', async () => {
  const native = (window as unknown as { coronaNative: Record<string, () => unknown> }).coronaNative
  const create = vi.spyOn(native, 'camera.create')
  create.mockResolvedValueOnce(7).mockReturnValueOnce(8).mockImplementationOnce(() => { throw Error('closed') })
  await expect(corona.createCamera(1, {})).resolves.toBe(7)
  await expect(corona.createCamera(1, {})).resolves.toBe(8)
  await expect(corona.createCamera(1, {})).rejects.toThrow('closed')
})

it('coalesces default creation and movement until it can activate then write the latest pose', async () => {
  const { view, create, list, activate, write } = viewport()
  const job = deferred<number>()
  create.mockReturnValueOnce(job.promise)
  let x = 0
  const written: number[] = []
  write.mockImplementation(() => written.push(x))
  const selecting = view.select(1)
  void view.select(1)
  for (x = 1; x <= 30; ++x) void view.apply()
  expect(create).toHaveBeenCalledTimes(1)
  expect(list).toHaveBeenCalledTimes(1)
  expect(activate).not.toHaveBeenCalled()
  expect(write).not.toHaveBeenCalled()
  job.resolve(9)
  await selecting
  expect(activate).toHaveBeenCalledWith(1, 9)
  expect(write).toHaveBeenCalledWith(1, 9)
  expect(activate.mock.invocationCallOrder[0]).toBeLessThan(write.mock.invocationCallOrder[0])
  expect(written).toEqual([31])
})

it('shares an outstanding request when reselecting a scene and drops inactive scene replies', async () => {
  const { view, create, activate, write } = viewport()
  const first = deferred<number>(), second = deferred<number>()
  create.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
  const a = view.select(1)
  void view.apply()
  const b = view.select(2)
  void view.select(1)
  second.resolve(20)
  first.resolve(10)
  await Promise.all([a, b])
  expect(create).toHaveBeenCalledTimes(2)
  expect(activate.mock.calls).toEqual([[1, 10]])
  expect(write).not.toHaveBeenCalled()
})

it('ignores a retired project even with a reused scene ID, and can retry a current failure', async () => {
  const { view, create, activate, failed } = viewport()
  const old = deferred<number>(), current = deferred<number>()
  create.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise).mockResolvedValueOnce(13)
  const a = view.select(1)
  view.reset()
  const b = view.select(1)
  old.reject(Error('retired'))
  await a
  void view.apply()
  expect(failed).not.toHaveBeenCalled()
  expect(create).toHaveBeenCalledTimes(2)
  current.reject(Error('current'))
  await b
  expect(failed).toHaveBeenCalledTimes(1)
  await view.apply()
  expect(activate.mock.calls).toEqual([[1, 13]])
})

it('does not replace a camera that was manually activated during automatic creation', async () => {
  const { view, create, list, activate, write, read } = viewport()
  create.mockResolvedValueOnce(10)
  const work = view.select(1)
  void view.apply()
  list.mockReturnValue([camera(10), camera(11, true)])
  await work
  expect(activate).not.toHaveBeenCalled()
  expect(write).not.toHaveBeenCalled()
  expect(read).toHaveBeenLastCalledWith(camera(11).pose)
})

it('submits every manual click, keeps the latest selection and ignores retired panel replies', async () => {
  const { create, list } = viewport()
  const first = deferred<number>(), second = deferred<number>(), stale = deferred<number>()
  create.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise).mockReturnValueOnce(stale.promise)
  const scene = ref(1)
  const host = document.createElement('div')
  const onCreating = vi.fn()
  const app = createApp(() => h(CameraPanel, { scene: scene.value, onCreating }))
  app.mount(host)
  try {
    const button = host.querySelector<HTMLButtonElement>('.btn--primary')!
    button.click()
    button.click()
    expect(onCreating.mock.calls).toEqual([[first.promise], [second.promise]])
    list.mockReturnValue([camera(12)])
    second.resolve(12)
    await second.promise
    list.mockReturnValue([camera(11), camera(12)])
    first.resolve(11)
    await first.promise
    await nextTick()
    expect(host.querySelectorAll('.row')).toHaveLength(2)
    expect(host.querySelector('.row--selected')?.textContent).toContain('#12')
    button.click()
    list.mockReturnValue([camera(21)])
    scene.value = 2
    await nextTick()
    stale.reject(Error('old scene'))
    await nextTick()
    expect(host.querySelector('.banner')).toBeNull()
    expect(host.querySelector('.row--selected')?.textContent).toContain('#21')
  } finally {
    app.unmount()
  }
})

it('does not clear unsaved edits if a camera is pending or completed during a save', async () => {
  const result = deferred<Awaited<ReturnType<typeof project.save>>>()
  const save = vi.spyOn(project, 'save').mockReturnValueOnce(result.promise)
  const pending = ref(true), revision = ref(0)
  const onSaved = vi.fn()
  const bar = ref<{ save: () => Promise<boolean> }>()
  const app = createApp(() => h(ProjectBar, {
    ref: bar, pendingEdits: pending.value, editRevision: revision.value, onSaved,
  }))
  app.mount(document.createElement('div'))
  try {
    await expect(bar.value!.save()).resolves.toBe(false)
    expect(save).not.toHaveBeenCalled()
    pending.value = false
    await nextTick()
    const saving = bar.value!.save()
    revision.value++
    await nextTick()
    result.resolve({} as Awaited<ReturnType<typeof project.save>>)
    await expect(saving).resolves.toBe(false)
    expect(onSaved).not.toHaveBeenCalled()
  } finally {
    app.unmount()
  }
})
