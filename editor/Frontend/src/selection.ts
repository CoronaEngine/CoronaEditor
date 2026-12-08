export interface Selection {
  scene: number | null
  actor: number | null
}

const STORAGE_KEY = 'corona.selection'
const CHANNEL_NAME = 'corona.selection'

type Listener = (selection: Selection) => void

export function readSelection(): Selection {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { scene: null, actor: null }
    const value = JSON.parse(raw) as Partial<Selection>
    return {
      scene: typeof value.scene === 'number' ? value.scene : null,
      actor: typeof value.actor === 'number' ? value.actor : null,
    }
  } catch {
    return { scene: null, actor: null }
  }
}

export function publishSelection(selection: Selection): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(selection))
  } catch {
    // file:// profiles may forbid storage; the channel below still works where available.
  }
  try {
    channel?.postMessage(selection)
  } catch {
    // a closed/unsupported channel must not break selection
  }
}

const channel: BroadcastChannel | null =
  typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANNEL_NAME) : null

/** Panels live in separate CEF tabs, so selection travels over storage + BroadcastChannel. */
export function subscribeSelection(listener: Listener): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) listener(readSelection())
  }
  const onMessage = (event: MessageEvent<Selection>) => listener(event.data)
  window.addEventListener('storage', onStorage)
  channel?.addEventListener('message', onMessage)
  return () => {
    window.removeEventListener('storage', onStorage)
    channel?.removeEventListener('message', onMessage)
  }
}
