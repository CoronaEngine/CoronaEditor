import { describe, expect, it, vi } from 'vitest'
import { BlueprintStore, STORAGE_KEY } from './storage'

class MemoryStorage {
  private readonly data = new Map<string, string>()

  get length(): number {
    return this.data.size
  }

  clear(): void {
    this.data.clear()
  }

  getItem(key: string): string | null {
    return this.data.get(key) ?? null
  }

  key(index: number): string | null {
    return [...this.data.keys()][index] ?? null
  }

  removeItem(key: string): void {
    this.data.delete(key)
  }

  setItem(key: string, value: string): void {
    this.data.set(key, value)
  }
}

const blocks = (label: string) => ({ blocks: [{ type: 'bp_log', fields: { TEXT: label } }] })

describe('BlueprintStore bridge backend', () => {
  it('uses the bridge when all four methods exist', () => {
    const bridge = {
      'blueprint.list': vi.fn(() => [{ id: 'a', name: 'A', updated_at: 1 }]),
      'blueprint.get': vi.fn(() => ({ id: 'a', name: 'A', scene: 3, updated_at: 1, blocks: { blocks: [] } })),
      'blueprint.save': vi.fn(() => 'a'),
      'blueprint.delete': vi.fn(),
    }
    const store = new BlueprintStore({ bridge, storage: null })

    expect(store.backend).toBe('bridge')
    expect(store.list(3)).toEqual([{ id: 'a', name: 'A', updated_at: 1 }])
    expect(store.get(3, 'a')?.scene).toBe(3)
    expect(store.save(3, null, { name: 'A', blocks: {} })).toBe('a')
    store.remove(3, 'a')

    expect(bridge['blueprint.list']).toHaveBeenCalledWith(3)
    expect(bridge['blueprint.get']).toHaveBeenCalledWith(3, 'a')
    expect(bridge['blueprint.save']).toHaveBeenCalledWith(3, null, { name: 'A', blocks: {} })
    expect(bridge['blueprint.delete']).toHaveBeenCalledWith(3, 'a')
  })

  it('falls back to local storage when the bridge is incomplete', () => {
    const bridge = { 'blueprint.list': vi.fn(() => []) }
    const store = new BlueprintStore({ bridge, storage: new MemoryStorage() })
    expect(store.backend).toBe('local')
  })

  it('drops malformed bridge rows instead of throwing', () => {
    const bridge = {
      'blueprint.list': () => [{ id: 'a', name: 'A', updated_at: 1 }, { nope: true }, 42],
      'blueprint.get': () => null,
      'blueprint.save': () => 'a',
      'blueprint.delete': () => undefined,
    }
    const store = new BlueprintStore({ bridge, storage: null })
    expect(store.list(1)).toEqual([{ id: 'a', name: 'A', updated_at: 1 }])
  })
})

describe('BlueprintStore local backend', () => {
  it('saves, lists and removes documents per scene', () => {
    const storage = new MemoryStorage()
    const store = new BlueprintStore({ bridge: null, storage })

    const id = store.save(1, null, { name: '蓝图 1', blocks: blocks('a') })
    expect(id).toMatch(/^bp-/)
    expect(store.list(1)).toHaveLength(1)
    expect(store.list(2)).toEqual([])

    store.save(1, id, { name: '蓝图 1 改名', blocks: blocks('b') })
    expect(store.list(1)[0].name).toBe('蓝图 1 改名')
    expect(store.get(1, id)?.blocks).toEqual(blocks('b'))

    store.remove(1, id)
    expect(store.list(1)).toEqual([])
  })

  it('keeps two documents independent when edited alternately', () => {
    const storage = new MemoryStorage()
    const store = new BlueprintStore({ bridge: null, storage })
    const first = store.save(1, null, { name: 'A', blocks: blocks('a') })
    const second = store.save(1, null, { name: 'B', blocks: blocks('b') })

    store.save(1, first, { name: 'A', blocks: blocks('a2') })
    store.save(1, second, { name: 'B', blocks: blocks('b2') })

    expect(store.get(1, first)?.blocks).toEqual(blocks('a2'))
    expect(store.get(1, second)?.blocks).toEqual(blocks('b2'))
  })

  it('discards an unreadable payload and recovers on the next save', () => {
    const storage = new MemoryStorage()
    storage.setItem(STORAGE_KEY, '{not json')
    const store = new BlueprintStore({ bridge: null, storage })

    expect(store.list(1)).toEqual([])
    expect(storage.getItem(STORAGE_KEY)).toBeNull()

    store.save(1, null, { name: '蓝图 1', blocks: blocks('a') })
    expect(store.list(1)).toHaveLength(1)
  })

  it('ignores malformed entries but keeps valid siblings', () => {
    const storage = new MemoryStorage()
    storage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        '1': [
          { id: 'a', name: 'A', scene: 1, updated_at: 1, blocks: { blocks: [] } },
          { id: 'broken', scene: 1 },
        ],
        'nope': [],
      }),
    )
    const store = new BlueprintStore({ bridge: null, storage })
    expect(store.list(1).map((item) => item.id)).toEqual(['a'])
  })
})

describe('BlueprintStore memory backend', () => {
  it('works for the session when local storage is unavailable', () => {
    const store = new BlueprintStore({ bridge: null, storage: null })
    expect(store.backend).toBe('memory')

    const id = store.save(4, null, { name: '临时', blocks: blocks('x') })
    expect(store.list(4)).toEqual([expect.objectContaining({ id, name: '临时' })])
    expect(store.get(4, id)?.blocks).toEqual(blocks('x'))
    store.remove(4, id)
    expect(store.list(4)).toEqual([])
  })
})
