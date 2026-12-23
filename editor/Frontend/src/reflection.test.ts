import { expect, it, vi } from 'vitest'
import { ReflectionClient, RemoteObject } from './reflection'

it('maps nested references and batches property reads and writes', async () => {
  const ref = { $ref: 'test', $type: 'Actor' }
  const call = vi.fn().mockResolvedValueOnce([ref]).mockResolvedValueOnce(['Player', true])
    .mockResolvedValueOnce([null]).mockResolvedValueOnce(null)
  const client = new ReflectionClient(call)
  const [actor] = await client.scene(1).get<RemoteObject[]>('actors')
  expect(await actor.read(['name', 'visible'])).toEqual({ name: 'Player', visible: true })
  expect(call).toHaveBeenNthCalledWith(2, 'reflection.batch', { calls: [
    { op: 'get', name: 'name', target: ref }, { op: 'get', name: 'visible', target: ref },
  ] })
  await actor.update({ name: 'new' })
  expect(call).toHaveBeenNthCalledWith(3, 'reflection.batch', {
    calls: [{ op: 'set', target: ref, name: 'name', value: 'new' }],
  })
  await actor.release()
  await expect(actor.get('id')).rejects.toThrow(/released/)
  expect(call).toHaveBeenCalledTimes(4)
})

it('preserves 64-bit integer arguments and responses without rounding', async () => {
  const large = 18446744073709551615n
  const call = vi.fn().mockResolvedValue({ $int: String(large) })
  const client = new ReflectionClient(call)
  expect(await client.invoke('scene.stop_sound', [1, large])).toBe(large)
  expect(call.mock.calls[0][1].args[1]).toEqual({ $int: String(large) })
})
