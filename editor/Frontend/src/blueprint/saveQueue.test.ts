import { describe, expect, it } from 'vitest'
import { createSaveQueue } from './saveQueue'

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe('save queue', () => {
  it('serializes tasks with the same key and overlaps different keys', async () => {
    const queue = createSaveQueue()
    const order: string[] = []

    const task = (label: string, ms: number) => async () => {
      order.push(`${label}:start`)
      await delay(ms)
      order.push(`${label}:end`)
      return label
    }

    const a1 = queue.run('a', task('a1', 20))
    const a2 = queue.run('a', task('a2', 0))
    const b1 = queue.run('b', task('b1', 0))

    await Promise.all([a1, a2, b1])

    expect(order.indexOf('a1:end')).toBeLessThan(order.indexOf('a2:start'))
    expect(order.indexOf('b1:start')).toBeLessThan(order.indexOf('a1:end'))
  })

  it('keeps running the next task after one fails', async () => {
    const queue = createSaveQueue()
    const failed = queue.run('a', async () => {
      throw new Error('disk full')
    })
    const next = queue.run('a', async () => 'ok')

    await expect(failed).rejects.toThrow('disk full')
    await expect(next).resolves.toBe('ok')
  })
})
