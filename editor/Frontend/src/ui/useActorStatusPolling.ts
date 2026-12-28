import { onBeforeUnmount, watch, type Ref } from 'vue'
import type { ActorSummary } from '../corona'
import { createActorStatusPoller, hasPendingActorAssets } from './actorStatus'

/** Poll the actor list while any actor is queued/loading; stop once every asset is terminal. */
export function useActorStatusPolling(
  scene: Ref<number | null>,
  actors: Ref<ActorSummary[]>,
  refresh: () => void,
  streaming: Ref<boolean>,
): void {
  const poller = createActorStatusPoller({
    isPending: () => !streaming.value && scene.value !== null && hasPendingActorAssets(actors.value),
    refresh,
  })

  watch(
    [scene, actors, streaming],
    () => poller.sync(),
    { immediate: true },
  )
  onBeforeUnmount(() => poller.stop())
}
