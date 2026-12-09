import { describe, expect, it } from 'vitest'
import { BlueprintStore, STORAGE_KEY } from './storage'
import type { BlueprintGraph } from './types'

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

const graph = (label: string): BlueprintGraph => ({
  version: 1,
  nodes: [{ id: 'a', type: 'on_start', position: { x: 0, y: 0 }, fields: { LABEL: label } }],
  edges: [],
})

const stored = (overrides: Record<string, unknown> = {}) => ({
  name: '蓝图 1',
  graph: graph('a'),
  variables: [],
  ...overrides,
})

type Call = [name: string, payload: unknown]

function fakeHost(handlers: Record<string, (payload: unknown) => unknown>) {
  const calls: Call[] = []
  const request = async (name: string, payload?: unknown) => {
    calls.push([name, payload])
    const handler = handlers[name]
    if (!handler) throw new Error(`unexpected signal ${name}`)
    return handler(payload)
  }
  return { request, calls }
}

describe('BlueprintStore signal backend', () => {
  it('uses the signal backend when project.current names this scene', async () => {
    const { request, calls } = fakeHost({
      'project.current': () => ({ scene: 7 }),
      'blueprint.list': () => ({ scene_id: 's1', documents: [{ id: 'a', name: 'A', updated_at: 1 }] }),
    })
    const store = new BlueprintStore({ request, storage: null })

    expect(await store.list(7)).toEqual([{ id: 'a', name: 'A', updated_at: 1 }])
    expect(store.backend).toBe('signal')
    expect(calls.map(([name]) => name)).toEqual(['project.current', 'blueprint.list'])
    expect(calls[1][1]).toEqual({ scene: 7 })
  })

  it('saves the graph, variables and module through one signal', async () => {
    const { request, calls } = fakeHost({
      'project.current': () => ({ scene: 7 }),
      'blueprint.save': (payload) => ({ id: (payload as { id: string }).id, updated_at: 42 }),
    })
    const store = new BlueprintStore({ request, storage: null })

    const saved = await store.save(7, 'bp-a-123456', stored({ variables: [{ name: 'score', value: 0, type: 'number' }] }))

    expect(saved).toEqual({ id: 'bp-a-123456', updated_at: 42 })
    expect(calls.at(-1)?.[0]).toBe('blueprint.save')
    expect(calls.at(-1)?.[1]).toMatchObject({
      scene: 7,
      id: 'bp-a-123456',
      name: '蓝图 1',
      variables: [{ name: 'score', value: 0, type: 'number' }],
    })
    expect(calls.at(-1)?.[1]).not.toHaveProperty('python')
  })

  it('renders through the signal channel without saving', async () => {
    const { request, calls } = fakeHost({
      'project.current': () => ({ scene: 7 }),
      'blueprint.render': () => ({
        source: 'HANDLERS = {}\n',
        line_map: [{ line: 2, node_id: 'n1' }],
        diagnostics: [{ severity: 'warning', message: '占位', node_id: 'n1' }],
        ok: true,
        handler_count: 0,
      }),
    })
    const store = new BlueprintStore({ request, storage: null })

    const rendered = await store.render(7, { id: 'bp-a-123456', name: '蓝图', graph: graph('a'), variables: [] })

    expect(rendered.source).toBe('HANDLERS = {}\n')
    expect(rendered.line_map).toEqual([{ line: 2, node_id: 'n1' }])
    expect(rendered.diagnostics[0].node_id).toBe('n1')
    expect(calls.at(-1)?.[0]).toBe('blueprint.render')
    expect(calls.some(([name]) => name === 'blueprint.save')).toBe(false)
  })

  it('reports a stale module and the disk source', async () => {
    const { request } = fakeHost({
      'project.current': () => ({ scene: 7 }),
      'blueprint.get': () => ({
        id: 'bp-a-123456', name: '蓝图', updated_at: 1, graph: graph('a'), variables: [],
        source: 'hand = 1\n', source_stale: true,
      }),
    })
    const store = new BlueprintStore({ request, storage: null })

    const loaded = await store.get(7, 'bp-a-123456')
    expect(loaded?.source_stale).toBe(true)
    expect(loaded?.document.scene).toBe(7)
  })

  it('keeps the signal backend when a save rejects', async () => {
    const { request } = fakeHost({
      'project.current': () => ({ scene: 7 }),
      'blueprint.save': () => {
        throw Object.assign(new Error('disk full'), { code: 'SAVE_FAILED' })
      },
    })
    const store = new BlueprintStore({ request, storage: new MemoryStorage() })

    await expect(store.save(7, 'bp-a-123456', stored())).rejects.toThrow('disk full')
    expect(store.backend).toBe('signal')
  })

  it('drops malformed rows instead of throwing', async () => {
    const { request } = fakeHost({
      'project.current': () => ({ scene: 7 }),
      'blueprint.list': () => ({ scene_id: 's1', documents: [null, 42, { id: 'a', name: 'A', updated_at: 1 }] }),
    })
    const store = new BlueprintStore({ request, storage: null })

    expect(await store.list(7)).toEqual([{ id: 'a', name: 'A', updated_at: 1 }])
  })
})

describe('BlueprintStore local fallback', () => {
  it('falls back to local storage when no project owns the scene', async () => {
    const { request } = fakeHost({ 'project.current': () => null })
    const store = new BlueprintStore({ request, storage: new MemoryStorage() })

    expect(await store.list(7)).toEqual([])
    expect(store.backend).toBe('local')
  })

  it('saves, lists and removes documents per scene', async () => {
    const storage = new MemoryStorage()
    const store = new BlueprintStore({ request: undefined, storage })

    const saved = await store.save(1, null, stored())
    expect(saved.id).toMatch(/^bp-/)
    expect(await store.list(1)).toHaveLength(1)
    expect(await store.list(2)).toEqual([])

    await store.save(1, saved.id, stored({ name: '蓝图 1 改名', graph: graph('b') }))
    expect((await store.list(1))[0].name).toBe('蓝图 1 改名')
    const loaded = await store.get(1, saved.id)
    expect(loaded?.document.graph).toEqual(graph('b'))
    expect(loaded?.source_stale).toBe(false)

    await store.remove(1, saved.id)
    expect(await store.list(1)).toEqual([])
  })

  it('keeps two documents independent when edited alternately', async () => {
    const store = new BlueprintStore({ request: undefined, storage: new MemoryStorage() })
    const first = (await store.save(1, null, stored({ name: 'A', graph: graph('a') }))).id
    const second = (await store.save(1, null, stored({ name: 'B', graph: graph('b') }))).id

    await store.save(1, first, stored({ name: 'A', graph: graph('a2') }))
    await store.save(1, second, stored({ name: 'B', graph: graph('b2') }))

    expect((await store.get(1, first))?.document.graph).toEqual(graph('a2'))
    expect((await store.get(1, second))?.document.graph).toEqual(graph('b2'))
  })

  it('discards an unreadable payload and recovers on the next save', async () => {
    const storage = new MemoryStorage()
    storage.setItem(STORAGE_KEY, '{not json')
    const store = new BlueprintStore({ request: undefined, storage })

    expect(await store.list(1)).toEqual([])
    expect(storage.getItem(STORAGE_KEY)).toBeNull()

    await store.save(1, null, stored())
    expect(await store.list(1)).toHaveLength(1)
  })

  it('ignores malformed entries but keeps valid siblings', async () => {
    const storage = new MemoryStorage()
    storage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        '1': [
          { id: 'a', name: 'A', scene: 1, updated_at: 1, graph: { version: 1, nodes: [], edges: [] }, variables: [] },
          { id: 'broken', scene: 1 },
        ],
        nope: [],
      }),
    )
    const store = new BlueprintStore({ request: undefined, storage })

    expect((await store.list(1)).map((item) => item.id)).toEqual(['a'])
  })
})

describe('BlueprintStore memory backend', () => {
  it('works for the session when local storage is unavailable', async () => {
    const store = new BlueprintStore({ request: undefined, storage: null })
    expect(store.backend).toBe('memory')

    const saved = await store.save(4, null, stored({ name: '临时' }))
    expect(await store.list(4)).toEqual([expect.objectContaining({ id: saved.id, name: '临时' })])
    expect((await store.get(4, saved.id))?.document.graph).toEqual(graph('a'))

    await store.remove(4, saved.id)
    expect(await store.list(4)).toEqual([])
  })
})

describe('minor guards', () => {
  it('mints an id when the caller passes null', async () => {
    const { request, calls } = fakeHost({
      'project.current': () => ({ scene: 7 }),
      'blueprint.save': (payload) => ({ id: (payload as { id: string }).id, updated_at: 1 }),
    })
    const store = new BlueprintStore({ request, storage: null })

    const saved = await store.save(7, null, stored())
    expect(saved.id).toMatch(/^bp-/)
    expect((calls.at(-1)?.[1] as { id: string }).id).toBe(saved.id)
  })

  it('re-probes a scene that resolved local before a project opened', async () => {
    let opened = false
    const { request } = fakeHost({
      'project.current': () => (opened ? { scene: 7 } : null),
      'blueprint.list': () => ({ scene_id: 's1', documents: [] }),
    })
    const store = new BlueprintStore({ request, storage: new MemoryStorage() })

    expect(await store.resolve(7)).toBe('local')
    opened = true
    expect(await store.resolve(7)).toBe('signal')
  })
})

describe('render fallback', () => {
  it('refuses to render on the local backend', async () => {
    const store = new BlueprintStore({ request: undefined, storage: new MemoryStorage() })
    await expect(
      store.render(1, { name: 'A', graph: graph('a'), variables: [] }),
    ).rejects.toThrow('无法生成预览')
  })
})
