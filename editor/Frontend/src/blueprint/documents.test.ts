import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  createDocument,
  inspectDocument,
  isVariableName,
  nextName,
  normalizeImportedGraph,
  sanitizeDocument,
  sanitizeGraph,
  sanitizeVariables,
} from './documents'
import { createId } from './ids'
import type { BlueprintDocument, BlueprintGraph, BlueprintSummary } from './types'

function summary(name: string, id = name): BlueprintSummary {
  return { id, name, updated_at: 0 }
}

const node = (id: string, type = 'on_start') => ({
  id,
  type,
  position: { x: 10, y: 20 },
  fields: {},
})

function graph(nodes: unknown[], edges: unknown[] = []): BlueprintGraph {
  return { version: 1, nodes: nodes as BlueprintGraph['nodes'], edges: edges as BlueprintGraph['edges'] }
}

function documentWith(value: BlueprintGraph): BlueprintDocument {
  return { id: 'doc', name: '蓝图 1', scene: 1, updated_at: 0, variables: [], graph: value }
}

describe('createId', () => {
  it('uses the prefix-time-random shape', () => {
    expect(createId('bp', 1, () => 0)).toBe('bp-1-000000')
    expect(createId('n')).toMatch(/^n-[0-9a-z]+-[0-9a-z]{6}$/)
  })
})

describe('nextName', () => {
  it('starts at 蓝图 1 and skips occupied names', () => {
    expect(nextName([])).toBe('蓝图 1')
    expect(nextName([summary('蓝图 1')])).toBe('蓝图 2')
    expect(nextName([summary('蓝图 1'), summary('蓝图 3')])).toBe('蓝图 2')
  })
})

describe('createDocument', () => {
  it('creates an empty graph document bound to the scene', () => {
    const document = createDocument(7, [summary('蓝图 1')])
    expect(document.scene).toBe(7)
    expect(document.name).toBe('蓝图 2')
    expect(document.graph).toEqual({ version: 1, nodes: [], edges: [] })
  })
})

describe('sanitizeDocument', () => {
  it('accepts a well-formed document', () => {
    const document = documentWith(graph([node('a')]))
    expect(sanitizeDocument(document)).toEqual(document)
  })

  it('rejects garbage instead of throwing', () => {
    expect(sanitizeDocument(null)).toBeNull()
    expect(sanitizeDocument('text')).toBeNull()
    expect(sanitizeDocument([])).toBeNull()
    expect(sanitizeDocument({ ...documentWith(graph([])), id: '' })).toBeNull()
    expect(sanitizeDocument({ ...documentWith(graph([])), scene: -1 })).toBeNull()
    expect(sanitizeDocument({ ...documentWith(graph([])), updated_at: 'now' })).toBeNull()
    expect(sanitizeDocument({ id: 'a', name: 'n', scene: 1, updated_at: 0 })).toBeNull()
  })
})

describe('sanitizeGraph', () => {
  it('drops unknown node types, bad positions and edges to missing nodes', () => {
    const value = sanitizeGraph(
      graph(
        [
          node('a'),
          { id: 'b', type: 'no_such_type', position: { x: 0, y: 0 }, fields: {} },
          { id: 'c', type: 'on_start', position: { x: 'no', y: 0 }, fields: {} },
          node('d', 'log'),
        ],
        [
          { id: 'e1', source: 'a', sourcePort: 'then', target: 'd', targetPort: 'exec' },
          { id: 'e2', source: 'a', sourcePort: 'then', target: 'missing', targetPort: 'exec' },
        ],
      ),
    )
    expect(value?.nodes.map((item) => item.id)).toEqual(['a', 'd'])
    expect(value?.edges.map((item) => item.id)).toEqual(['e1'])
  })

  it('drops edges with unknown ports and duplicate input connections', () => {
    const value = sanitizeGraph(
      graph(
        [node('a'), node('b', 'log'), node('c', 'number')],
        [
          { id: 'e1', source: 'a', sourcePort: 'nope', target: 'b', targetPort: 'exec' },
          { id: 'e2', source: 'a', sourcePort: 'then', target: 'b', targetPort: 'exec' },
          { id: 'e3', source: 'c', sourcePort: 'value', target: 'b', targetPort: 'TEXT' },
          { id: 'e4', source: 'a', sourcePort: 'then', target: 'b', targetPort: 'TEXT' },
        ],
      ),
    )
    expect(value?.edges.map((item) => item.id)).toEqual(['e2', 'e3'])
  })

  it('keeps only one edge from an exec output', () => {
    const value = sanitizeGraph(
      graph(
        [node('a'), node('b', 'log'), node('c', 'log')],
        [
          { id: 'e1', source: 'a', sourcePort: 'then', target: 'b', targetPort: 'exec' },
          { id: 'e2', source: 'a', sourcePort: 'then', target: 'c', targetPort: 'exec' },
        ],
      ),
    )
    expect(value?.edges.map((item) => item.id)).toEqual(['e1'])
  })

  it('keeps only the first node when ids repeat', () => {
    const value = sanitizeGraph(graph([node('a'), node('a', 'log')]))
    expect(value?.nodes).toHaveLength(1)
    expect(value?.nodes[0].type).toBe('on_start')
  })

  it('rejects payloads without node/edge arrays', () => {
    expect(sanitizeGraph(null)).toBeNull()
    expect(sanitizeGraph({ nodes: [] })).toBeNull()
    expect(sanitizeGraph([1, 2])).toBeNull()
  })
})

describe('normalizeImportedGraph', () => {
  it('accepts the exported wrapper and a bare graph', () => {
    const exported = { format: 'corona.blueprint.v2', name: 'x', graph: graph([node('a')]) }
    expect(normalizeImportedGraph(exported)?.nodes).toHaveLength(1)
    expect(normalizeImportedGraph(graph([node('a'), node('b')]))?.nodes).toHaveLength(2)
  })

  it('rejects unknown shapes', () => {
    expect(normalizeImportedGraph(null)).toBeNull()
    expect(normalizeImportedGraph({ blocks: [] })).toBeNull()
  })
})

describe('inspectDocument', () => {
  it('delegates to the graph inspection with scene references', () => {
    const document = documentWith(
      graph(
        [node('a'), { id: 'b', type: 'destroy_actor', position: { x: 0, y: 0 }, fields: { ACTOR: '9' } }],
        [{ id: 'e1', source: 'a', sourcePort: 'then', target: 'b', targetPort: 'exec' }],
      ),
    )
    const issues = inspectDocument(document, { actors: new Set(['g-1']) })
    expect(issues).toEqual([
      expect.objectContaining({ nodeId: 'b', message: expect.stringContaining('旧版对象引用（#9）') }),
    ])
  })
})

describe('sanitizeVariables', () => {
  it('keeps the first of two variables with the same name', () => {
    expect(
      sanitizeVariables([
        { name: 'score', value: 0, type: 'number' },
        { name: 'score', value: 1, type: 'number' },
      ]),
    ).toEqual([{ name: 'score', value: 0, type: 'number' }])
  })

  it('drops names that are not Python identifiers', () => {
    expect(sanitizeVariables([{ name: '1x', value: 0, type: 'number' }])).toEqual([])
    expect(sanitizeVariables([{ name: '', value: 0, type: 'number' }])).toEqual([])
  })

  it('drops Python keywords and defaults a missing value', () => {
    expect(sanitizeVariables([{ name: 'while', value: 0, type: 'number' }])).toEqual([])
    expect(sanitizeVariables([{ name: '得分', type: 'number' }])).toEqual([
      { name: '得分', value: 0, type: 'number' },
    ])
  })

  it('keeps a document round trip with variables', () => {
    const parsed = sanitizeDocument({
      id: 'a', name: 'A', scene: 1, updated_at: 1, graph: { version: 1, nodes: [], edges: [] },
      variables: [{ name: 'score', value: 3, type: 'number' }],
    })
    expect(parsed?.variables).toEqual([{ name: 'score', value: 3, type: 'number' }])
  })

  it('accepts identifiers and rejects keywords by name', () => {
    expect(isVariableName('score')).toBe(true)
    expect(isVariableName('得分')).toBe(true)
    expect(isVariableName('while')).toBe(false)
    expect(isVariableName('1x')).toBe(false)
    expect(isVariableName('')).toBe(false)
    expect(isVariableName(3)).toBe(false)
  })
})

describe('reserved variable names', () => {
  it('rejects names the generated module already binds', () => {
    for (const name of ['ctx', 'event', 'dt', 'HANDLERS', 'math', 'random', '__line_map__']) {
      expect(isVariableName(name), name).toBe(false)
    }
    expect(isVariableName('score')).toBe(true)
  })
})

it('refuses to open or import a graph that would lose an unavailable SDK node', () => {
  const value = graph([node('a'), node('b', 'sdk.Actor.removed')])
  expect(() => sanitizeDocument(documentWith(value))).toThrow('不可用')
  expect(() => normalizeImportedGraph(value)).toThrow('不可用')
})

describe('WolfDemo editor round trip', () => {
  it.each(['bp-demo-000001', 'bp-demo-000002'])('preserves all fields and edges of %s', (id) => {
    const path = `../../../tests/fixtures/wolf_demo/blueprints/${id}.json`
    const raw = JSON.parse(readFileSync(path, 'utf8'))
    expect(normalizeImportedGraph(raw)).toEqual(raw.graph)
    expect(sanitizeVariables(raw.variables)).toEqual(raw.variables)
  })
})
