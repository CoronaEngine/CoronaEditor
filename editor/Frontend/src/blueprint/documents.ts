import { createId } from './ids'
import { emptyGraph, inspectGraph } from './nodes/graph'
import { nodeDefinition, nodePort } from './nodes/definitions'
import type {
  BlueprintDocument,
  BlueprintEdge,
  BlueprintGraph,
  BlueprintNode,
  BlueprintSummary,
  BlueprintVariable,
  BlockingIssue,
} from './types'

export { inspectGraph }

const PYTHON_KEYWORDS = new Set([
  'False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break', 'class',
  'continue', 'def', 'del', 'elif', 'else', 'except', 'finally', 'for', 'from', 'global',
  'if', 'import', 'in', 'is', 'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return',
  'try', 'while', 'with', 'yield',
])

/** Python 标识符（允许中文，学生更容易读）。 */
const IDENTIFIER = /^[\p{L}_][\p{L}\p{N}_]*$/u

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

/** 取第一个没被占用的「蓝图 N」。 */
export function nextName(existing: BlueprintSummary[]): string {
  const used = new Set(existing.map((document) => document.name))
  for (let index = 1; ; index += 1) {
    const name = `蓝图 ${index}`
    if (!used.has(name)) return name
  }
}

export function createDocument(scene: number, existing: BlueprintSummary[] = []): BlueprintDocument {
  return {
    id: createId('bp'),
    name: nextName(existing),
    scene,
    updated_at: Date.now(),
    variables: [],
    graph: emptyGraph(),
  }
}

/** 生成模块自己会绑定的名字：变量同名会遮蔽参数或覆盖契约常量。 */
const RESERVED_VARIABLE_NAMES = new Set([
  'ctx',
  'event',
  'dt',
  'HANDLERS',
  'math',
  'random',
  '__blueprint_id__',
  '__blueprint_name__',
  '__line_map__',
])

/** 变量名必须是合法 Python 标识符且不是关键字（生成时直接写成全局变量名）。 */
export function isVariableName(name: unknown): name is string {
  return (
    typeof name === 'string' &&
    IDENTIFIER.test(name) &&
    !PYTHON_KEYWORDS.has(name) &&
    !RESERVED_VARIABLE_NAMES.has(name)
  )
}

/** 变量表：丢掉非标识符、Python 关键字与重名（保留第一条）。 */
export function sanitizeVariables(raw: unknown): BlueprintVariable[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const variables: BlueprintVariable[] = []
  for (const item of raw) {
    if (!isRecord(item)) continue
    const name = item.name
    if (!isVariableName(name) || seen.has(name)) continue
    seen.add(name)
    const type = item.type === 'text' || item.type === 'bool' ? item.type : 'number'
    let value: string | number | boolean = item.value as string | number | boolean
    if (type === 'text' && typeof value !== 'string') value = ''
    else if (type === 'bool' && typeof value !== 'boolean') value = false
    else if (type === 'number' && (typeof value !== 'number' || !Number.isFinite(value))) value = 0
    variables.push({ name, value, type })
  }
  return variables
}

function sanitizeNode(raw: unknown): BlueprintNode | null {
  if (!isRecord(raw)) return null
  const { id, type, position, fields } = raw
  if (typeof id !== 'string' || id.length === 0) return null
  if (typeof type !== 'string' || !nodeDefinition(type)) return null
  if (!isRecord(position) || !isFiniteNumber(position.x) || !isFiniteNumber(position.y)) return null
  const cleanFields: Record<string, string | number> = {}
  if (isRecord(fields)) {
    for (const [key, value] of Object.entries(fields)) {
      if (typeof value === 'string' || isFiniteNumber(value)) cleanFields[key] = value
    }
  }
  return { id, type, position: { x: position.x, y: position.y }, fields: cleanFields }
}

function sanitizeEdge(raw: unknown, nodes: Map<string, BlueprintNode>): BlueprintEdge | null {
  if (!isRecord(raw)) return null
  const { id, source, sourcePort, target, targetPort } = raw
  if (typeof id !== 'string' || id.length === 0) return null
  if (typeof source !== 'string' || typeof target !== 'string') return null
  if (typeof sourcePort !== 'string' || typeof targetPort !== 'string') return null
  const sourceNode = nodes.get(source)
  const targetNode = nodes.get(target)
  if (!sourceNode || !targetNode) return null
  // 端口必须还在节点定义里，否则连线无法渲染也无法编译。
  if (!nodePort(sourceNode.type, sourcePort, 'output')) return null
  if (!nodePort(targetNode.type, targetPort, 'input')) return null
  return { id, source, sourcePort, target, targetPort }
}

/** 校验一段外部数据是不是合法的节点图；脏数据返回 null，由调用方丢弃。 */
export function sanitizeGraph(raw: unknown): BlueprintGraph | null {
  if (!isRecord(raw)) return null
  if (!Array.isArray(raw.nodes) || !Array.isArray(raw.edges)) return null

  const nodes: BlueprintNode[] = []
  const byId = new Map<string, BlueprintNode>()
  for (const item of raw.nodes) {
    const node = sanitizeNode(item)
    if (!node || byId.has(node.id)) continue
    nodes.push(node)
    byId.set(node.id, node)
  }

  const edges: BlueprintEdge[] = []
  const edgeIds = new Set<string>()
  for (const item of raw.edges) {
    const edge = sanitizeEdge(item, byId)
    if (!edge || edgeIds.has(edge.id)) continue
    // 同一个输入端口只保留一条线；执行输出也只能接一条线。
    const occupied = edges.some(
      (existing) => existing.target === edge.target && existing.targetPort === edge.targetPort,
    )
    if (occupied) continue
    const sourceNode = byId.get(edge.source)
    const sourcePort = sourceNode ? nodePort(sourceNode.type, edge.sourcePort, 'output') : null
    if (sourcePort?.type === 'exec') {
      const exits = edges.some(
        (existing) => existing.source === edge.source && existing.sourcePort === edge.sourcePort,
      )
      if (exits) continue
    }
    edges.push(edge)
    edgeIds.add(edge.id)
  }

  const version = isFiniteNumber(raw.version) ? raw.version : 1
  return { version, nodes, edges }
}

// A missing SDK member or changed signature must never turn a saved graph
// into a partially deleted graph on the next autosave.
function readGraph(raw: unknown): BlueprintGraph | null {
  const graph = sanitizeGraph(raw)
  if (graph && isRecord(raw) && Array.isArray(raw.nodes) && Array.isArray(raw.edges) &&
      (graph.nodes.length !== raw.nodes.length || graph.edges.length !== raw.edges.length)) {
    throw new Error('蓝图包含不可用的节点或连线，请检查引擎接口和节点库版本')
  }
  return graph
}

/** 导入文件：接受导出的 `{ graph }` 或裸节点图。 */
export function normalizeImportedGraph(raw: unknown): BlueprintGraph | null {
  if (!isRecord(raw)) return null
  return readGraph(isRecord(raw.graph) ? raw.graph : raw)
}

/** 校验一条外部数据是不是蓝图文档；脏数据返回 null，由调用方丢弃。 */
export function sanitizeDocument(raw: unknown): BlueprintDocument | null {
  if (!isRecord(raw)) return null
  const { id, name, scene, updated_at: updatedAt } = raw
  if (typeof id !== 'string' || id.length === 0) return null
  if (typeof name !== 'string' || name.length === 0) return null
  if (typeof scene !== 'number' || !Number.isInteger(scene) || scene < 0) return null
  if (typeof updatedAt !== 'number' || !Number.isFinite(updatedAt)) return null
  const graph = readGraph(raw.graph)
  if (!graph) return null
  return { id, name, scene, updated_at: updatedAt, variables: sanitizeVariables(raw.variables), graph }
}

export function sanitizeSummary(raw: unknown): BlueprintSummary | null {
  if (!isRecord(raw)) return null
  const { id, name, updated_at: updatedAt } = raw
  if (typeof id !== 'string' || id.length === 0) return null
  if (typeof name !== 'string' || name.length === 0) return null
  if (typeof updatedAt !== 'number' || !Number.isFinite(updatedAt)) return null
  return { id, name, updated_at: updatedAt }
}

/** 结构检查：事件是否齐、执行流是否可达、对象引用是否还有效。 */
export function inspectDocument(
  document: BlueprintDocument,
  known?: { actors?: Set<string>; cameras?: Set<number>; variables?: Set<string> },
): BlockingIssue[] {
  return inspectGraph(document.graph, known)
}
