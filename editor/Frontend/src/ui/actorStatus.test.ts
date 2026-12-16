import { afterEach, describe, expect, it, vi } from 'vitest'
import { createActorStatusPoller, hasPendingActorAssets } from './actorStatus'

afterEach(() => {
  vi.useRealTimers()
})

describe('hasPendingActorAssets', () => {
  it('is true while any actor is queued or loading', () => {
    expect(hasPendingActorAssets([])).toBe(false)
    expect(hasPendingActorAssets([{ asset: 'ready' }])).toBe(false)
    expect(hasPendingActorAssets([{ asset: 'failed' }])).toBe(false)
    expect(hasPendingActorAssets([{ asset: 'ready' }, { asset: 'queued' }])).toBe(true)
    expect(hasPendingActorAssets([{ asset: 'loading' }])).toBe(true)
  })
})

describe('createActorStatusPoller', () => {
  it('refreshes until the pending state settles', () => {
    vi.useFakeTimers()
    let pending = true
    let refreshCount = 0
    const poller = createActorStatusPoller({
      isPending: () => pending,
      refresh: () => {
        refreshCount += 1
      },
      intervalMs: 100,
    })

    poller.sync()
    vi.advanceTimersByTime(250)
    expect(refreshCount).toBe(2)

    pending = false
    vi.advanceTimersByTime(100)
    expect(refreshCount).toBe(3)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not start when nothing is pending', () => {
    vi.useFakeTimers()
    const refresh = vi.fn()
    const poller = createActorStatusPoller({ isPending: () => false, refresh })

    poller.sync()
    vi.advanceTimersByTime(1000)
    expect(refresh).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('stops if a refresh throws', () => {
    vi.useFakeTimers()
    const poller = createActorStatusPoller({
      isPending: () => true,
      refresh: () => {
        throw new Error('bridge closed')
      },
      intervalMs: 100,
    })

    poller.sync()
    vi.advanceTimersByTime(100)
    expect(vi.getTimerCount()).toBe(0)
  })
})
