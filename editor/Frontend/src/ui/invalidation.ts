export interface DebouncedRefresh {
  schedule: () => void
  cancel: () => void
}

/**
 * Coalesce invalidation notifications into one refresh after a quiet period. This is only for
 * payload-free notifications such as scene.changed (refresh what is there); events carrying data
 * must keep their own cadence.
 */
export function createDebouncedRefresh(
  refresh: () => void,
  waitMs = 50,
): DebouncedRefresh {
  let timer: ReturnType<typeof setTimeout> | null = null

  const cancel = (): void => {
    if (timer === null) return
    clearTimeout(timer)
    timer = null
  }

  return {
    schedule: () => {
      // A new invalidation starts the quiet period again, so a burst of actor-creation events
      // produces one list refresh after the burst instead of one refresh per actor.
      if (timer !== null) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = null
        refresh()
      }, waitMs)
    },
    cancel,
  }
}
