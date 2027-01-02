import { PORT_COLOURS } from '../catalog'
import { createId } from '../ids'
import type { BlueprintEdge, BlueprintGraph, BlueprintNode, NodePortDef, PortType } from '../types'
import { defaultFields, nodeDefinition, nodePort } from './definitions'

/** 画布上节点的形状，和 Vue Flow 的 Node 结构兼容（故意不 import 它，方便单测）。 */
export interface CanvasNode {
  id: string
  type: 'blueprint'
  position: { x: number; y: number }
  data: { nodeType: string; fields: Record<string, string | number> }
}

export interface CanvasEdge {
  id: string
  source: string
  sourceHandle: string
  target: string
  targetHandle: string
  type: string
  animated?: boolean
  markerEnd?: string
  style?: Record<string, string>
  data?: { portType: PortType }
}

export function emptyGraph(): BlueprintGraph {
  return { version: 1, nodes: [], edges: [] }
}

export function createNode(
  type: string,
  position: { x: number; y: number },
  id: string = createId('n'),
): BlueprintNode | null {
  if (!nodeDefinition(type)) return null
  return { id, type, position: { x: Math.round(position.x), y: Math.round(position.y) }, fields: defaultFields(type) }
}

/** 端口类型 → 连线外观。执行线更粗并带箭头，数据线按类型着色。 */
export function edgeVisual(type: PortType): {
  stroke: string
  strokeWidth: number
  marker: boolean
  curve: string
} {
  if (type === 'exec') {
    return { stroke: PORT_COLOURS.exec, strokeWidth: 2.5, marker: true, curve: 'smoothstep' }
  }
  return { stroke: PORT_COLOURS[type], strokeWidth: 2, marker: false, curve: 'default' }
}

export function portTypeOf(port: NodePortDef | null): PortType {
  return port?.type ?? 'any'
}

function portLabel(type: PortType): string {
  switch (type) {
    case 'number':
      return '数字'
    case 'text':
      return '文本'
    case 'boolean':
      return '真假'
    case 'exec':
      return '执行'
    default:
      return '任意'
  }
}

export interface ConnectionTarget {
  nodeId: string
  portId: string
}

export interface ConnectionCheck {
  ok: boolean
  reason?: string
}

/** 连线规则：执行接执行；数据同类型或任意；目标输入只能有一条线。 */
export function canConnect(
  graph: BlueprintGraph,
  source: ConnectionTarget,
  target: ConnectionTarget,
): ConnectionCheck {
  if (source.nodeId === target.nodeId) return { ok: false, reason: '不能连到同一个节点' }
  const sourceNode = graph.nodes.find((node) => node.id === source.nodeId)
  const targetNode = graph.nodes.find((node) => node.id === target.nodeId)
  if (!sourceNode || !targetNode) return { ok: false, reason: '节点不存在' }

  const from = nodePort(sourceNode.type, source.portId, 'output')
  const to = nodePort(targetNode.type, target.portId, 'input')
  if (!from || !to) return { ok: false, reason: '端口不存在' }

  const duplicated = graph.edges.some(
    (edge) =>
      edge.source === source.nodeId &&
      edge.sourcePort === source.portId &&
      edge.target === target.nodeId &&
      edge.targetPort === target.portId,
  )
  if (duplicated) return { ok: false, reason: '这两个端口已经连过了' }

  if (from.type === 'exec' || to.type === 'exec') {
    if (from.type !== 'exec' || to.type !== 'exec') {
      return { ok: false, reason: '执行端口只能接执行端口' }
    }
    const exits = graph.edges.some(
      (edge) => edge.source === source.nodeId && edge.sourcePort === source.portId,
    )
    if (exits) return { ok: false, reason: '执行输出只能接一条线，先断开原来的' }
    return { ok: true }
  }

  if (to.objectType && to.objectType !== from.objectType) {
    return { ok: false, reason: `需要 ${to.objectType} 类型的插件对象` }
  }
  if (from.objectType && to.type !== 'any') {
    return { ok: false, reason: `${from.objectType} 不能接到${portLabel(to.type)}` }
  }
  if (from.type === 'any' || to.type === 'any' || from.type === to.type) return { ok: true }
  return { ok: false, reason: `${portLabel(from.type)}不能接到${portLabel(to.type)}` }
}

/** 目标输入端口上已有的连线（数据输入只保留一条）。 */
export function edgeInto(graph: BlueprintGraph, target: ConnectionTarget): BlueprintEdge | null {
  return (
    graph.edges.find(
      (edge) => edge.target === target.nodeId && edge.targetPort === target.portId,
    ) ?? null
  )
}

export function makeCanvasEdge(graph: BlueprintGraph, edge: BlueprintEdge): CanvasEdge {
  const sourceNode = graph.nodes.find((node) => node.id === edge.source)
  const type = portTypeOf(sourceNode ? nodePort(sourceNode.type, edge.sourcePort, 'output') : null)
  const visual = edgeVisual(type)
  return {
    id: edge.id,
    source: edge.source,
    sourceHandle: edge.sourcePort,
    target: edge.target,
    targetHandle: edge.targetPort,
    type: visual.curve,
    markerEnd: visual.marker ? 'arrowclosed' : undefined,
    style: { stroke: visual.stroke, strokeWidth: String(visual.strokeWidth) },
    data: { portType: type },
  }
}

/** 文档 → 画布元素。 */
export function toCanvas(graph: BlueprintGraph): { nodes: CanvasNode[]; edges: CanvasEdge[] } {
  const nodes: CanvasNode[] = graph.nodes.map((node) => ({
    id: node.id,
    type: 'blueprint',
    position: { x: node.position.x, y: node.position.y },
    data: { nodeType: node.type, fields: { ...node.fields } },
  }))
  return { nodes, edges: graph.edges.map((edge) => makeCanvasEdge(graph, edge)) }
}

/** 画布元素 → 文档；丢掉未知节点和悬空连线。 */
export function fromCanvas(nodes: CanvasNode[], edges: CanvasEdge[]): BlueprintGraph {
  const live = nodes.filter((node) => nodeDefinition(node.data.nodeType))
  const alive = new Set(live.map((node) => node.id))
  return {
    version: 1,
    nodes: live.map((node) => ({
      id: node.id,
      type: node.data.nodeType,
      position: { x: Math.round(node.position.x), y: Math.round(node.position.y) },
      fields: { ...node.data.fields },
    })),
    edges: edges
      .filter((edge) => alive.has(edge.source) && alive.has(edge.target))
      .map((edge) => ({
        id: edge.id,
        source: edge.source,
        sourcePort: edge.sourceHandle,
        target: edge.target,
        targetPort: edge.targetHandle,
      })),
  }
}

/** 从事件节点沿执行线能走到的节点集合。 */
export function reachableFromEvents(graph: BlueprintGraph): Set<string> {
  const outgoing = new Map<string, string[]>()
  for (const edge of graph.edges) {
    const sourceNode = graph.nodes.find((node) => node.id === edge.source)
    const port = sourceNode ? nodePort(sourceNode.type, edge.sourcePort, 'output') : null
    if (port?.type !== 'exec') continue
    const list = outgoing.get(edge.source) ?? []
    list.push(edge.target)
    outgoing.set(edge.source, list)
  }

  const seen = new Set<string>()
  const queue: string[] = []
  for (const node of graph.nodes) {
    const definition = nodeDefinition(node.type)
    if (definition?.category !== 'events') continue
    seen.add(node.id)
    queue.push(node.id)
  }
  while (queue.length > 0) {
    const current = queue.shift() as string
    for (const next of outgoing.get(current) ?? []) {
      if (seen.has(next)) continue
      seen.add(next)
      queue.push(next)
    }
  }
  return seen
}

/** 结构检查：没有事件、节点没接执行流、引用了不存在的对象/相机。 */
export function inspectGraph(
  graph: BlueprintGraph,
  known?: { actors?: Set<string>; cameras?: Set<number>; variables?: Set<string> },
): { level: 'error' | 'warning'; message: string; nodeId?: string }[] {
  const issues: { level: 'error' | 'warning'; message: string; nodeId?: string }[] = []
  const reachable = reachableFromEvents(graph)
  let eventCount = 0

  for (const node of graph.nodes) {
    const definition = nodeDefinition(node.type)
    if (!definition) {
      issues.push({ level: 'warning', message: `未知的节点类型「${node.type}」，已忽略`, nodeId: node.id })
      continue
    }
    if (definition.category === 'events') {
      eventCount += 1
      continue
    }
    if (definition.inputs.some((port) => port.type === 'exec') && !reachable.has(node.id)) {
      issues.push({
        level: 'warning',
        message: `「${definition.label}」没有接在事件执行流上，不会运行`,
        nodeId: node.id,
      })
    }
    if (known?.actors) {
      // 动作节点用 ACTOR 指对象；播放音效用 SOURCE 指空间音源，同样存 GUID。
      for (const fieldId of ['ACTOR', 'SOURCE'] as const) {
        const raw = node.fields[fieldId]
        const text = raw === undefined ? '' : String(raw)
        if (text.length === 0 || text === '0') continue
        if (/^\d+$/.test(text)) {
          issues.push({
            level: 'warning',
            message: `「${definition.label}」使用旧版对象引用（#${text}），请重新选择`,
            nodeId: node.id,
          })
        } else if (!known.actors.has(text)) {
          issues.push({
            level: 'warning',
            message: `「${definition.label}」引用的对象不在当前场景`,
            nodeId: node.id,
          })
        }
      }
    }
    if (known?.cameras) {
      const raw = node.fields.CAMERA_INDEX
      if (raw !== undefined) {
        const index = Number(raw)
        if (Number.isInteger(index) && (index < 0 || index >= known.cameras.size)) {
          issues.push({
            level: 'warning',
            message: `「${definition.label}」的相机序号 ${index} 超出场景相机数量`,
            nodeId: node.id,
          })
        }
      } else if (node.fields.CAMERA !== undefined) {
        // 旧版存的是桥接相机 id；新字段是列表下标，直接沿用会静默切错相机。
        issues.push({
          level: 'warning',
          message: `「${definition.label}」使用旧版相机引用，请重新选择`,
          nodeId: node.id,
        })
      }
    }
    if (known?.variables) {
      const variable = node.fields.VAR
      if (typeof variable === 'string' && variable.length > 0 && !known.variables.has(variable)) {
        issues.push({
          level: 'error',
          message: `「${definition.label}」引用的变量「${variable}」未声明`,
          nodeId: node.id,
        })
      }
    }
  }

  if (eventCount === 0) {
    // 没有事件是整张图的阻断问题，排在最前面。
    issues.unshift({ level: 'error', message: '缺少事件节点：蓝图至少需要一个「当…」节点才会运行' })
  }
  return issues
}
