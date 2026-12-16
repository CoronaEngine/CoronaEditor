import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDebouncedRefresh } from './invalidation'

afterEach(() => {
  vi.useRealTimers()
})

describe('createDebouncedRefresh', () => {
  it('coalesces a burst into one refresh after the quiet period', () => {
    vi.useFakeTimers()
    const refresh = vi.fn()
    const scheduler = createDebouncedRefresh(refresh, 50)

    scheduler.schedule()
    vi.advanceTimersByTime(25)
    scheduler.schedule()
    vi.advanceTimersByTime(25)
    scheduler.schedule()
    expect(refresh).not.toHaveBeenCalled()

    vi.advanceTimersByTime(49)
    expect(refresh).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('cancels a pending refresh', () => {
    vi.useFakeTimers()
    const refresh = vi.fn()
    const scheduler = createDebouncedRefresh(refresh, 50)

    scheduler.schedule()
    scheduler.cancel()
    vi.advanceTimersByTime(100)
    expect(refresh).not.toHaveBeenCalled()
  })
})
