import type { ActorSummary } from '../corona'

/** True while the actor list can still change from loading to a terminal asset state. */
export function hasPendingActorAssets(
  actors: ReadonlyArray<Pick<ActorSummary, 'asset'>>,
): boolean {
  return actors.some((actor) => actor.asset === 'queued' || actor.asset === 'loading')
}

export interface ActorStatusPollerOptions {
  isPending: () => boolean
  refresh: () => void
  intervalMs?: number
}

export interface ActorStatusPoller {
  /** Start polling when pending, or stop when the pending work has settled. */
  sync: () => void
  stop: () => void
}

/**
 * Small reusable polling controller. It exists because the scene-level invalidation event fires
 * when actors are created, not when their geometry finishes loading; the list therefore needs a
 * follow-up query while any actor is still queued/loading. The caller owns the list state and
 * passes a refresh callback so this helper does not depend on Vue or the native bridge.
 */
export function createActorStatusPoller(options: ActorStatusPollerOptions): ActorStatusPoller {
  const intervalMs = options.intervalMs ?? 500
  let timer: ReturnType<typeof setInterval> | null = null

  const stop = (): void => {
    if (timer === null) return
    clearInterval(timer)
    timer = null
  }

  const tick = (): void => {
    try {
      options.refresh()
    } catch {
      stop()
      return
    }
    if (!options.isPending()) stop()
  }

  return {
    sync: () => {
      if (!options.isPending()) {
        stop()
        return
      }
      if (timer === null) timer = setInterval(tick, intervalMs)
    },
    stop,
  }
}
