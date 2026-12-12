import { describe, expect, it } from 'vitest'
import { copySelection, pasteSelection } from './clipboard'
import type { BlueprintEdge, BlueprintGraph } from './types'

const node = (id: string) => ({
  id,
  type: 'on_start',
  position: { x: 10, y: 20 },
  fields: { A: 1 } as Record<string, string | number>,
})

const edge = (id: string, source: string, target: string): BlueprintEdge => ({
  id,
  source,
  sourcePort: 'then',
  target,
  targetPort: 'exec',
})

const graph: BlueprintGraph = {
  version: 1,
  nodes: [node('n1'), node('n2'), node('n3')],
  edges: [edge('e1', 'n1', 'n2'), edge('e2', 'n2', 'n3')],
}

describe('clipboard', () => {
  it('copies only the selected nodes and the edges between them', () => {
    const payload = copySelection(graph, new Set(['n1', 'n2']))

    expect(payload.nodes.map((item) => item.id)).toEqual(['n1', 'n2'])
    expect(payload.edges.map((item) => item.id)).toEqual(['e1'])
    expect(payload.nodes[0]).not.toBe(graph.nodes[0])
    expect(payload.nodes[0].fields).not.toBe(graph.nodes[0].fields)
  })

  it('pastes with new ids, an offset and only internal edges', () => {
    const payload = copySelection(graph, new Set(['n1', 'n2']))
    let counter = 0
    const mint = (prefix: string): string => `${prefix}-new${(counter += 1)}`

    const result = pasteSelection(graph, payload, 40, mint)

    expect(result.ids).toEqual(['n-new1', 'n-new2'])
    expect(result.graph.nodes.slice(3).map((item) => item.position)).toEqual([
      { x: 50, y: 60 },
      { x: 50, y: 60 },
    ])
    const pastedEdges = result.graph.edges.slice(2)
    expect(pastedEdges).toHaveLength(1)
    expect(pastedEdges[0].source).toBe('n-new1')
    expect(pastedEdges[0].target).toBe('n-new2')
  })

  it('drops a payload edge whose end is not part of the paste', () => {
    const payload = { nodes: [node('n2')], edges: [edge('e1', 'n1', 'n2')] }
    const result = pasteSelection(graph, payload, 0, (prefix) => `${prefix}-x`)
    expect(result.graph.edges).toHaveLength(2)
  })
})
