import { shallowReactive } from 'vue'
import { isBlueprintCategory, PORT_COLOURS } from '../catalog'
import type { NodeDefinition, NodePortDef } from '../types'

export const NODE_DEFINITIONS = shallowReactive<NodeDefinition[]>([])
const DEFINITION_MAP = new Map<string, NodeDefinition>()

/** Install a complete snapshot before parsing documents or rendering the palette. */
export function installCatalog(payload: unknown): string {
  const { nodes, start } = (payload ?? {}) as { nodes?: NodeDefinition[]; start?: string }
  const next = new Map<string, NodeDefinition>()
  if (!Array.isArray(nodes)) throw new Error('无法读取蓝图节点库')
  for (const node of nodes) {
    if (!node || typeof node.type !== 'string' || !node.type || next.has(node.type) ||
        typeof node.label !== 'string' || !isBlueprintCategory(node.category) ||
        !['python', 'engine'].includes(node.source) ||
        !Array.isArray(node.inputs) || !Array.isArray(node.outputs) ||
        !Array.isArray(node.fields ?? [])) throw new Error('蓝图节点定义无效')
    const ids = new Set<string>()
    for (const port of [...node.inputs, ...node.outputs]) {
      if (!port?.id || ids.has(port.id) || !Object.hasOwn(PORT_COLOURS, port.type)) {
        throw new Error(`蓝图节点端口无效：${node.type}`)
      }
      ids.add(port.id)
    }
    next.set(node.type, node)
  }
  if (!start || next.get(start)?.category !== 'events') throw new Error('蓝图缺少起始事件')
  DEFINITION_MAP.clear()
  for (const [type, node] of next) DEFINITION_MAP.set(type, node)
  NODE_DEFINITIONS.splice(0, NODE_DEFINITIONS.length, ...nodes)
  return start
}

export function nodeDefinition(type: string): NodeDefinition | null {
  return DEFINITION_MAP.get(type) ?? null
}

export function nodeTypes(): string[] {
  return NODE_DEFINITIONS.map((definition) => definition.type)
}

/** 节点上某个端口的定义；找不到返回 null。 */
export function nodePort(
  type: string,
  portId: string,
  direction: 'input' | 'output',
): NodePortDef | null {
  const definition = nodeDefinition(type)
  if (!definition) return null
  const ports = direction === 'input' ? definition.inputs : definition.outputs
  return ports.find((port) => port.id === portId) ?? null
}

/** 新节点的初始字段：固定参数的默认值 + 数据输入的字面量。 */
export function defaultFields(type: string): Record<string, string | number> {
  const definition = nodeDefinition(type)
  if (!definition) return {}
  const fields: Record<string, string | number> = {}
  for (const field of definition.fields ?? []) fields[field.id] = field.default
  for (const port of definition.inputs) {
    if (port.type !== 'exec' && port.default !== undefined) fields[port.id] = port.default
  }
  return fields
}
