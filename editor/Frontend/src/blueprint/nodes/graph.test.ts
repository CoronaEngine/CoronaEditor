import { describe, expect, it } from 'vitest'
import {
  canConnect,
  createNode,
  edgeInto,
  emptyGraph,
  fromCanvas,
  inspectGraph,
  reachableFromEvents,
  toCanvas,
} from './graph'
import type { BlueprintEdge, BlueprintGraph, BlueprintNode } from '../types'
import { nodePort } from './definitions'

function makeNode(type: string, id: string, x = 0, y = 0): BlueprintNode {
  const node = createNode(type, { x, y }, id)
  if (!node) throw new Error(`unknown type ${type}`)
  return node
}

function makeGraph(nodes: BlueprintNode[], edges: BlueprintEdge[] = []): BlueprintGraph {
  return { version: 1, nodes, edges }
}

const edge = (
  id: string,
  source: string,
  sourcePort: string,
  target: string,
  targetPort: string,
): BlueprintEdge => ({ id, source, sourcePort, target, targetPort })

describe('createNode', () => {
  it('creates a node with rounded position and default fields', () => {
    expect(createNode('move_actor', { x: 10.6, y: -3.2 }, 'n1')).toEqual({
      id: 'n1',
      type: 'move_actor',
      position: { x: 11, y: -3 },
      fields: { ACTOR: '0', DX: 0, DY: 0, DZ: 0 },
    })
  })

  it('rejects unknown types', () => {
    expect(createNode('nope', { x: 0, y: 0 })).toBeNull()
  })
})

describe('canConnect', () => {
  const graph = makeGraph([makeNode('on_start', 'a'), makeNode('log', 'b'), makeNode('number', 'c'), makeNode('text', 'd')])

  it('allows exec to exec', () => {
    expect(canConnect(graph, { nodeId: 'a', portId: 'then' }, { nodeId: 'b', portId: 'exec' })).toEqual({ ok: true })
  })

  it('rejects exec to data and data to exec', () => {
    expect(canConnect(graph, { nodeId: 'a', portId: 'then' }, { nodeId: 'b', portId: 'TEXT' }).ok).toBe(false)
    expect(canConnect(graph, { nodeId: 'c', portId: 'value' }, { nodeId: 'b', portId: 'exec' }).ok).toBe(false)
  })

  it('allows matching data types and any', () => {
    expect(canConnect(graph, { nodeId: 'c', portId: 'value' }, { nodeId: 'b', portId: 'TEXT' }).ok).toBe(true)
    expect(canConnect(graph, { nodeId: 'd', portId: 'value' }, { nodeId: 'b', portId: 'TEXT' }).ok).toBe(true)
  })

  it('checks plugin object identity before accepting generic data ports', () => {
    const out = nodePort('number', 'value', 'output')!
    const input = nodePort('log', 'TEXT', 'input')!
    const original = { ...out }
    const connect = () => canConnect(graph, { nodeId: 'c', portId: 'value' }, { nodeId: 'b', portId: 'TEXT' })
    try {
      input.objectType = 'calc.Counter'
      expect(connect().ok).toBe(false)
      out.type = 'any'
      out.objectType = 'calc.Other'
      expect(connect().ok).toBe(false)
      out.objectType = 'calc.Counter'
      expect(connect().ok).toBe(true)
    } finally {
      delete input.objectType
      delete out.objectType
      Object.assign(out, original)
    }
  })

  it('rejects mismatched types, self links and duplicates', () => {
    const withCompare = makeGraph([...graph.nodes, makeNode('compare', 'e')])
    expect(
      canConnect(withCompare, { nodeId: 'c', portId: 'value' }, { nodeId: 'e', portId: 'A' }).ok,
    ).toBe(true)
    expect(
      canConnect(withCompare, { nodeId: 'd', portId: 'value' }, { nodeId: 'e', portId: 'A' }).ok,
    ).toBe(false)
    expect(canConnect(withCompare, { nodeId: 'c', portId: 'value' }, { nodeId: 'c', portId: 'A' }).ok).toBe(false)

    const linked = makeGraph(graph.nodes, [edge('e1', 'c', 'value', 'e', 'A')])
    expect(canConnect(linked, { nodeId: 'c', portId: 'value' }, { nodeId: 'e', portId: 'A' }).ok).toBe(false)
  })
  it('rejects a second edge from the same exec output', () => {
    const linked = makeGraph(
      [makeNode('on_start', 'a'), makeNode('log', 'b'), makeNode('log', 'c')],
      [edge('e1', 'a', 'then', 'b', 'exec')],
    )
    expect(canConnect(linked, { nodeId: 'a', portId: 'then' }, { nodeId: 'c', portId: 'exec' })).toEqual({
      ok: false,
      reason: expect.stringContaining('一条线'),
    })
  })
})

describe('edgeInto', () => {
  it('finds the edge feeding an input port', () => {
    const graph = makeGraph([makeNode('number', 'a'), makeNode('compare', 'b')], [edge('e1', 'a', 'value', 'b', 'A')])
    expect(edgeInto(graph, { nodeId: 'b', portId: 'A' })?.id).toBe('e1')
    expect(edgeInto(graph, { nodeId: 'b', portId: 'B' })).toBeNull()
  })
})

describe('canvas round trip', () => {
  it('preserves nodes, fields, positions and edges', () => {
    const graph = makeGraph(
      [
        { ...makeNode('on_start', 'a', 12, 34) },
        { ...makeNode('move_actor', 'b', 200, 40), fields: { ACTOR: '2', DX: 1, DY: 2, DZ: 3 } },
      ],
      [edge('e1', 'a', 'then', 'b', 'exec')],
    )
    const canvas = toCanvas(graph)
    expect(canvas.nodes[0].data.nodeType).toBe('on_start')
    expect(canvas.nodes[1].data.fields.ACTOR).toBe('2')
    expect(canvas.edges[0].sourceHandle).toBe('then')

    const restored = fromCanvas(canvas.nodes, canvas.edges)
    expect(restored).toEqual(graph)
  })

  it('drops edges that point at removed nodes', () => {
    const graph = makeGraph([makeNode('on_start', 'a'), makeNode('log', 'b')], [edge('e1', 'a', 'then', 'b', 'exec')])
    const canvas = toCanvas(graph)
    const restored = fromCanvas(canvas.nodes.filter((node) => node.id !== 'b'), canvas.edges)
    expect(restored.nodes).toHaveLength(1)
    expect(restored.edges).toEqual([])
  })
})

describe('reachability and inspection', () => {
  it('walks exec edges from event nodes', () => {
    const graph = makeGraph(
      [makeNode('on_start', 'a'), makeNode('log', 'b'), makeNode('log', 'c')],
      [edge('e1', 'a', 'then', 'b', 'exec')],
    )
    expect([...reachableFromEvents(graph)].sort()).toEqual(['a', 'b'])
  })

  it('errors when there is no event node', () => {
    const issues = inspectGraph(makeGraph([makeNode('log', 'a')]))
    expect(issues[0]).toMatchObject({ level: 'error', message: expect.stringContaining('事件') })
  })

  it('warns about exec nodes that are not reachable from an event', () => {
    const graph = makeGraph(
      [makeNode('on_start', 'a'), makeNode('log', 'b'), makeNode('wait', 'c')],
      [edge('e1', 'a', 'then', 'b', 'exec')],
    )
    const issues = inspectGraph(graph)
    expect(issues).toEqual([
      expect.objectContaining({ level: 'warning', nodeId: 'c', message: expect.stringContaining('不会运行') }),
    ])
  })

  it('does not warn about data-only nodes', () => {
    const graph = makeGraph([makeNode('on_start', 'a'), makeNode('number', 'b')])
    expect(inspectGraph(graph)).toEqual([])
  })

  it('warns about legacy and unknown actor references', () => {
    const graph = makeGraph(
      [
        makeNode('on_start', 'a'),
        { ...makeNode('move_actor', 'b'), fields: { ACTOR: '9', DX: 0, DY: 0, DZ: 0 } },
        { ...makeNode('move_actor', 'c'), fields: { ACTOR: 'g-missing', DX: 0, DY: 0, DZ: 0 } },
      ],
      [edge('e1', 'a', 'then', 'b', 'exec'), edge('e2', 'b', 'then', 'c', 'exec')],
    )
    const issues = inspectGraph(graph, { actors: new Set(['g-1']) })
    expect(issues).toEqual([
      expect.objectContaining({ nodeId: 'b', message: expect.stringContaining('旧版对象引用（#9）') }),
      expect.objectContaining({ nodeId: 'c', message: expect.stringContaining('不在当前场景') }),
    ])
  })

  it('warns when the camera index is out of range', () => {
    const graph = makeGraph(
      [makeNode('on_start', 'a'), { ...makeNode('switch_camera', 'b'), fields: { CAMERA_INDEX: 7 } }],
      [edge('e1', 'a', 'then', 'b', 'exec')],
    )
    const issues = inspectGraph(graph, { cameras: new Set([0, 1]) })
    expect(issues).toEqual([
      expect.objectContaining({ nodeId: 'b', message: expect.stringContaining('相机序号 7') }),
    ])
  })

  it('warns about a legacy camera id instead of retargeting it silently', () => {
    const graph = makeGraph(
      [makeNode('on_start', 'a'), { ...makeNode('switch_camera', 'b'), fields: { CAMERA: '2' } }],
      [edge('e1', 'a', 'then', 'b', 'exec')],
    )
    const issues = inspectGraph(graph, { cameras: new Set([0, 1, 2]) })
    expect(issues).toEqual([
      expect.objectContaining({ nodeId: 'b', message: expect.stringContaining('旧版相机引用') }),
    ])
  })

  it('stays quiet for the "0" placeholder and known references', () => {
    const graph = makeGraph(
      [
        makeNode('on_start', 'a'),
        { ...makeNode('move_actor', 'b'), fields: { ACTOR: 'g-1', DX: 0, DY: 0, DZ: 0 } },
      ],
      [edge('e1', 'a', 'then', 'b', 'exec')],
    )
    expect(inspectGraph(graph, { actors: new Set(['g-1']), cameras: new Set() })).toEqual([])
  })

  it('reports unknown node types', () => {
    const graph = makeGraph([{ ...makeNode('log', 'a'), type: 'made_up' }])
    const issues = inspectGraph(graph)
    expect(issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ level: 'warning', message: expect.stringContaining('未知') }),
        expect.objectContaining({ level: 'error' }),
      ]),
    )
  })

  it('reports a variable the document does not declare', () => {
    const graph = makeGraph([
      makeNode('on_start', 'a'),
      { ...makeNode('get_var', 'b'), fields: { VAR: 'nope' } },
      { ...makeNode('get_var', 'c'), fields: { VAR: 'score' } },
    ])
    const issues = inspectGraph(graph, { variables: new Set(['score']) })
    expect(issues).toEqual([
      expect.objectContaining({ nodeId: 'b', level: 'error', message: expect.stringContaining('nope') }),
    ])
  })
})

describe('emptyGraph', () => {
  it('returns a versioned empty graph', () => {
    expect(emptyGraph()).toEqual({ version: 1, nodes: [], edges: [] })
  })
})

describe('play_sound source reference', () => {
  it('warns when the sound source actor is gone', () => {
    const graph = makeGraph(
      [makeNode('on_start', 'a'), { ...makeNode('play_sound', 'b'), fields: { PATH: 'a.wav', LOOP: 'false', SOURCE: 'g-missing' } }],
      [edge('e1', 'a', 'then', 'b', 'exec')],
    )
    const issues = inspectGraph(graph, { actors: new Set(['g-1']) })
    expect(issues).toEqual([
      expect.objectContaining({ nodeId: 'b', message: expect.stringContaining('不在当前场景') }),
    ])
  })
})
