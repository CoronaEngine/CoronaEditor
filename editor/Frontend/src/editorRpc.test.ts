import { expect, it, vi } from 'vitest'
import { RpcClient } from './editorRpc'

it('matches responses by id, forwards business errors and rejects pending work on close', async () => {
  const ws = { send: vi.fn(), close: vi.fn(), readyState: 0 } as unknown as WebSocket
  const client = new RpcClient(() => '12345:secret', () => ws)
  const one = client.call('project.current', {})
  const two = client.call('project.open', {})
  await vi.waitFor(() => expect(ws.onopen).toBeTruthy())
  ws.onopen!({} as Event)
  expect(ws.send).toHaveBeenNthCalledWith(1, 'secret')
  const reply = (data: unknown) => ws.onmessage!({data: JSON.stringify(data)} as MessageEvent)
  reply({jsonrpc:'2.0', id:2, error:{code:-32000, message:'failed', data:{code:'FAILED', details:42}}})
  reply({jsonrpc:'2.0', id:1, result:7})
  await expect(two).rejects.toMatchObject({code:'FAILED', details:42})
  await expect(one).resolves.toBe(7)
  const three = client.call('project.save', {})
  ws.onclose!({} as CloseEvent)
  await expect(three).rejects.toThrow(/closed/)
})

it('waits for runtime startup and never replays a write on reconnect', async () => {
  vi.useFakeTimers()
  try {
    const sockets: WebSocket[] = []
    let endpoint = ''
    const client = new RpcClient(() => endpoint, () => {
      const ws = { send: vi.fn(), close: vi.fn() } as unknown as WebSocket
      sockets.push(ws)
      return ws
    })
    const first = client.call('project.save', {})
    expect(sockets).toHaveLength(0)
    endpoint = '45678:secret'
    vi.advanceTimersByTime(100)
    sockets[0].onopen!({} as Event)
    sockets[0].onclose!({} as CloseEvent)
    await expect(first).rejects.toThrow(/closed/)
    const second = client.call('project.current', {})
    sockets[1].onopen!({} as Event)
    expect(sockets[1].send).toHaveBeenCalledTimes(2)
    expect(sockets[1].send).toHaveBeenLastCalledWith(expect.stringContaining('project.current'))
    sockets[1].onmessage!({ data: '{"jsonrpc":"2.0","id":2,"result":null}' } as MessageEvent)
    await expect(second).resolves.toBeNull()
  } finally {
    vi.useRealTimers()
  }
})

it('routes notifications independently of responses and removes listeners', async () => {
  const ws = { send: vi.fn(), close: vi.fn() } as unknown as WebSocket
  const client = new RpcClient(() => '12345:secret', () => ws)
  const listener = vi.fn()
  const off = client.on('scene.changed', listener)
  const result = client.call('project.current', {})
  ws.onopen!({} as Event)
  const notify = () => ws.onmessage!({data:'{"jsonrpc":"2.0","method":"scene.changed","params":{}}'} as MessageEvent)
  notify()
  off()
  notify()
  expect(listener).toHaveBeenCalledTimes(1)
  ws.onmessage!({data:'{"jsonrpc":"2.0","id":1,"result":7}'} as MessageEvent)
  await expect(result).resolves.toBe(7)
})

it('reconnects an idle scene subscriber and refreshes changes missed during disconnect', () => {
  vi.useFakeTimers()
  try {
    const sockets: WebSocket[] = []
    const client = new RpcClient(() => '12345:secret', () => {
      const ws = { send: vi.fn(), close: vi.fn() } as unknown as WebSocket
      sockets.push(ws)
      return ws
    })
    const listener = vi.fn()
    const stop = client.on('scene.changed', listener)
    sockets[0].onopen!({} as Event)
    sockets[0].onclose!({} as CloseEvent)
    vi.advanceTimersByTime(1000)
    sockets[1].onopen!({} as Event)
    expect(listener).toHaveBeenCalledTimes(1)
    expect(sockets[1].send).toHaveBeenCalledTimes(1)
    expect(sockets[1].send).toHaveBeenCalledWith('secret')
    stop()
    sockets[1].onclose!({} as CloseEvent)
    vi.advanceTimersByTime(2000)
    expect(sockets).toHaveLength(2)
  } finally {
    vi.useRealTimers()
  }
})
