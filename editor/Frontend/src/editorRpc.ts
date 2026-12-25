type Pending = {
  message: string
  resolve: (value: unknown) => void
  reject: (reason: Error) => void
  timer: ReturnType<typeof setTimeout>
}

export class RpcClient {
  private socket?: WebSocket
  private connecting = false
  private nextId = 1
  private pending = new Map<number, Pending>()
  private listeners = new Set<() => void>()
  private reconnect?: ReturnType<typeof setTimeout>
  private connectedBefore = false
  private generation = 0

  get version() { return this.generation }

  on(_event: 'scene.changed', listener: () => void) {
    this.listeners.add(listener)
    this.ensureConnected()
    return () => {
      this.listeners.delete(listener)
      if (!this.listeners.size) clearTimeout(this.reconnect)
    }
  }

  private ensureConnected() {
    if (this.socket || this.connecting) return
    clearTimeout(this.reconnect)
    this.connecting = true
    this.connect(Date.now() + 15_000)
  }

  private invalidate() {
    for (const listener of this.listeners) {
      try { listener() } catch (error) { console.error(error) }
    }
  }

  constructor(
    private endpoint: () => string,
    private open: (url: string) => WebSocket = url => new WebSocket(url),
  ) {}

  call(method: string, params: unknown): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const id = this.nextId++
      const message = JSON.stringify({ jsonrpc: '2.0', method, params, id })
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(method + ' timed out'))
      }, 900_000)
      this.pending.set(id, { message, resolve, reject, timer })
      if (this.socket?.readyState === 1) {
        this.socket.send(message)
      } else this.ensureConnected()
    })
  }

  private fail(message: string) {
    this.generation++
    const socket = this.socket
    this.socket = undefined
    this.connecting = false
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer)
      entry.reject(new Error(message))
    }
    this.pending.clear()
    socket?.close()
    if (this.listeners.size) {
      this.reconnect = setTimeout(() => this.ensureConnected(), 1000)
    }
  }

  private connect(deadline: number) {
    try {
      // The page may be created before the embedded runtime enters its loop.
      const endpoint = this.endpoint()
      if (!endpoint && Date.now() < deadline) {
        setTimeout(() => this.connect(deadline), 100)
        return
      }
      const [port, token] = endpoint.split(':')
      if (!/^\d+$/.test(port) || !token) throw new Error('Editor RPC unavailable')
      const ws = this.socket = this.open('ws://127.0.0.1:' + port)
      const timeout = setTimeout(() => {
        if (this.socket === ws) this.fail('Editor RPC connection timed out')
      }, 10_000)
      ws.onopen = () => {
        clearTimeout(timeout)
        if (this.socket !== ws) return
        this.connecting = false
        ws.send(token)
        for (const entry of this.pending.values()) ws.send(entry.message)
        if (this.connectedBefore) this.invalidate()
        this.connectedBefore = true
      }
      ws.onclose = ws.onerror = () => {
        clearTimeout(timeout)
        if (this.socket === ws) this.fail('Editor RPC connection closed')
      }
      ws.onmessage = event => {
        if (this.socket !== ws) return
        try {
          const response = JSON.parse(event.data)
          if (response.jsonrpc === '2.0' && response.id === undefined && response.method === 'scene.changed') {
            this.invalidate()
            return
          }
          const entry = this.pending.get(response.id)
          if (!entry) return
          this.pending.delete(response.id)
          clearTimeout(entry.timer)
          const error = response.error
          if (error) {
            entry.reject(Object.assign(new Error(error.message), {
              code: error.data?.code ?? error.code, details: error.data?.details,
            }))
          } else entry.resolve(response.result)
        } catch {
          this.fail('Invalid editor RPC response')
        }
      }
    } catch (error) {
      this.fail(String(error))
    }
  }
}

type Host = {
  coronaNative?: Record<string, () => string>
  __mockEditorRequest?: (name: string, payload: unknown) => unknown
}

const host = globalThis as Host
const client = new RpcClient(() => host.coronaNative?.__rpcEndpoint?.() ?? '')

export function connectionVersion() { return client.version }

export function on(event: 'scene.changed', listener: () => void): () => void {
  if (!host.coronaNative?.__rpcEndpoint || host.__mockEditorRequest) return () => {}
  return client.on(event, listener)
}

export function hasEditorRpc() {
  return typeof host.coronaNative?.__rpcEndpoint === 'function' || !!host.__mockEditorRequest
}

export async function request<T = unknown>(name: string, payload: unknown = {}): Promise<T> {
  if (host.__mockEditorRequest) return host.__mockEditorRequest(name, payload) as T
  return client.call(name, payload) as Promise<T>
}
