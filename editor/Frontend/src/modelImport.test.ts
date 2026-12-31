import { afterEach, expect, it, vi } from 'vitest'
import { corona, importModelAndCreateActor, waitForModel } from './corona'
import { recordEdit } from './core/operations'

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers() })

it('reports stages and accepts a ready model after the former deadline', async () => {
  vi.useFakeTimers()
  vi.spyOn(corona, 'modelState').mockResolvedValueOnce('queued').mockResolvedValueOnce('loading').mockResolvedValue('ready')
  const progress = vi.fn()
  const result = waitForModel(1, 2, { onProgress: progress })
  await vi.advanceTimersByTimeAsync(0)
  vi.setSystemTime(Date.now() + 60_000)
  await vi.advanceTimersByTimeAsync(48)
  await expect(result).resolves.toBe('ready')
  expect(progress.mock.calls.flat()).toEqual(['queued', 'loading', 'ready'])
})

it('cancels loading before actor creation and releases the temporary model', async () => {
  const controller = new AbortController()
  vi.spyOn(recordEdit, 'withResource').mockImplementation(async (target, run) =>
    run({ target, check() {}, async finish() {} }))
  vi.spyOn(corona, 'importModel').mockResolvedValue(2)
  vi.spyOn(corona, 'modelState').mockResolvedValue('loading')
  const release = vi.spyOn(corona, 'releaseModel').mockResolvedValue(undefined)
  const create = vi.spyOn(corona, 'createActor').mockResolvedValue(3)
  const result = importModelAndCreateActor(1, 'file.obj', {
    signal: controller.signal, onProgress: state => { if (state === 'loading') controller.abort() },
  })
  await expect(result).rejects.toMatchObject({ name: 'AbortError' })
  expect(create).not.toHaveBeenCalled()
  expect(release).toHaveBeenCalledOnce()
})

it('cancels a queued import without letting a later write overtake the active one', async () => {
  const target = { documentId: 1, kind: 'assets' } as const
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const first = recordEdit.withResource(target, () => gate)
  const controller = new AbortController()
  const load = vi.spyOn(corona, 'importModel')
  const second = importModelAndCreateActor(1, 'second.obj', { signal: controller.signal })
  const write = vi.fn(async () => 3)
  const third = recordEdit.withResource(target, write)
  controller.abort()
  try {
    await expect(second).rejects.toMatchObject({ name: 'AbortError' })
    expect(load).not.toHaveBeenCalled()
    expect(write).not.toHaveBeenCalled()
  } finally {
    release()
    await first
    await expect(third).resolves.toBe(3)
  }
})

it('ignores a late ready result when the page leaves during a native read', async () => {
  const { createApp, h } = await import('vue')
  const { useModelImport } = await import('./useModelImport')
  let task!: ReturnType<typeof useModelImport>
  const app = createApp({ setup() { task = useModelImport(() => 1); return () => h('div') } })
  app.mount(document.createElement('div'))
  try {
    let ready!: () => void
    vi.spyOn(corona, 'importModel').mockResolvedValue(2)
    vi.spyOn(corona, 'modelState').mockImplementation(() => new Promise(resolve => {
      ready = () => resolve('ready')
    }))
    const release = vi.spyOn(corona, 'releaseModel').mockResolvedValue(undefined)
    const create = vi.spyOn(corona, 'createActor').mockResolvedValue(3)
    const result = task.run(1, 'file.obj')
    await vi.waitFor(() => expect(ready).toBeDefined())
    window.dispatchEvent(new Event('pagehide'))
    await expect(result).resolves.toBeNull()
    ready()
    await Promise.resolve()
    expect(create).not.toHaveBeenCalled()
    expect(release).toHaveBeenCalledOnce()
  } finally {
    window.dispatchEvent(new Event('pageshow'))
    app.unmount()
  }
})
