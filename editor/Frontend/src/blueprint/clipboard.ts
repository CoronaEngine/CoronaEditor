/** 画布复制/粘贴：只搬运选中节点与它们之间的连线。 */

import type { BlueprintEdge, BlueprintGraph, BlueprintNode } from './types'

export interface ClipboardPayload {
  nodes: BlueprintNode[]
  edges: BlueprintEdge[]
}

export function copySelection(graph: BlueprintGraph, ids: ReadonlySet<string>): ClipboardPayload {
  const nodes = graph.nodes
    .filter((node) => ids.has(node.id))
    .map((node) => ({
      ...node,
      position: { ...node.position },
      fields: { ...node.fields },
    }))
  const edges = graph.edges
    .filter((edge) => ids.has(edge.source) && ids.has(edge.target))
    .map((edge) => ({ ...edge }))
  return { nodes, edges }
}

/**
 * 把剪贴板内容贴回图里：节点/连线换新 id、位置偏移；两端不在粘贴内容里的连线丢弃。
 * `mint` 由调用方提供（画布用 `createId`），测试可以给确定性的 id。
 */
export function pasteSelection(
  graph: BlueprintGraph,
  payload: ClipboardPayload,
  offset = 40,
  mint: (prefix: string) => string,
): { graph: BlueprintGraph; ids: string[] } {
  const remap = new Map<string, string>()
  const nodes = payload.nodes.map((node) => {
    const id = mint('n')
    remap.set(node.id, id)
    return {
      ...node,
      id,
      position: { x: node.position.x + offset, y: node.position.y + offset },
      fields: { ...node.fields },
    }
  })
  const edges: BlueprintEdge[] = []
  for (const edge of payload.edges) {
    const source = remap.get(edge.source)
    const target = remap.get(edge.target)
    if (!source || !target) continue
    edges.push({ ...edge, id: mint('e'), source, target })
  }
  return {
    graph: {
      version: graph.version,
      nodes: [...graph.nodes, ...nodes],
      edges: [...graph.edges, ...edges],
    },
    ids: nodes.map((node) => node.id),
  }
}
