import { nodeDefinition, nodePort } from '../nodes/definitions'
import type { BlueprintEdge, BlueprintNode, NodePortDef } from '../types'
import type { CompileDiagnostic } from './types'
import { pyBool, pyNumber, pyString } from './pyLiteral'

/** 编译数据流时共享的状态。 */
export interface ExpressionContext {
  nodes: Map<string, BlueprintNode>
  /** key: `${targetNodeId}:${targetPortId}` → 数据连线。 */
  dataEdges: Map<string, BlueprintEdge>
  diagnostics: CompileDiagnostic[]
  flags: { math: boolean; random: boolean }
  reported: Set<string>
}

const ARITHMETIC: Record<string, string> = {
  ADD: '+',
  SUB: '-',
  MUL: '*',
  DIV: '/',
  MOD: '%',
  POW: '**',
}

const COMPARISON: Record<string, string> = {
  EQ: '==',
  NEQ: '!=',
  LT: '<',
  LTE: '<=',
  GT: '>',
  GTE: '>=',
}

const ROUND_FUNCTION: Record<string, string> = {
  FLOOR: 'math.floor',
  ROUND: 'round',
  CEIL: 'math.ceil',
  ABS: 'abs',
  SQRT: 'math.sqrt',
}

export function reportOnce(
  context: ExpressionContext,
  key: string,
  diagnostic: CompileDiagnostic,
): void {
  if (context.reported.has(key)) return
  context.reported.add(key)
  context.diagnostics.push(diagnostic)
}

/** 端口没连线时使用的字面量。 */
export function literalForPort(port: NodePortDef | null, value?: string | number): string {
  if (!port) return 'None'
  switch (port.type) {
    case 'number':
      return pyNumber(value ?? port.default, 0)
    case 'boolean':
      return pyBool(value ?? port.default)
    case 'text':
    case 'any':
      return pyString(value ?? port.default ?? '')
    default:
      return 'None'
  }
}

function fallbackForOutput(node: BlueprintNode, portId: string): string {
  const port = nodePort(node.type, portId, 'output')
  switch (port?.type) {
    case 'number':
      return '0'
    case 'boolean':
      return 'False'
    case 'text':
      return '""'
    default:
      return 'None'
  }
}

/** 读取一个数据输入端口对应的 Python 表达式。 */
export function inputExpr(
  context: ExpressionContext,
  node: BlueprintNode,
  portId: string,
  ancestors: Set<string>,
): string {
  const port = nodePort(node.type, portId, 'input')
  const edge = context.dataEdges.get(`${node.id}:${portId}`)
  if (!edge) return literalForPort(port, node.fields[portId])

  const source = context.nodes.get(edge.source)
  if (!source) return literalForPort(port, node.fields[portId])
  if (ancestors.has(source.id)) {
    reportOnce(context, `cycle:${node.id}:${portId}`, {
      severity: 'error',
      message: '数据连线成环，已按默认值生成',
      nodeId: node.id,
    })
    return literalForPort(port)
  }
  return outputExpr(context, source, edge.sourcePort, ancestors)
}

/** 数据输出端口对应的 Python 表达式；按节点类型内联展开。 */
export function outputExpr(
  context: ExpressionContext,
  node: BlueprintNode,
  portId: string,
  ancestors: Set<string>,
): string {
  const definition = nodeDefinition(node.type)
  if (!definition) return fallbackForOutput(node, portId)

  const stack = new Set(ancestors)
  stack.add(node.id)
  const read = (port: string): string => inputExpr(context, node, port, stack)

  switch (node.type) {
    case 'number':
      return pyNumber(node.fields.NUM, 0)

    case 'arithmetic': {
      const operator = ARITHMETIC[String(node.fields.OP ?? 'ADD')] ?? '+'
      return `(${read('A')}) ${operator} (${read('B')})`
    }

    case 'math_round': {
      const operation = String(node.fields.OP ?? 'FLOOR')
      const func = ROUND_FUNCTION[operation] ?? 'math.floor'
      if (func.startsWith('math.')) context.flags.math = true
      return `${func}(${read('NUM')})`
    }

    case 'random_int':
      context.flags.random = true
      return `random.randint(int(${read('MIN')}), int(${read('MAX')}))`

    case 'random_float':
      context.flags.random = true
      return `random.uniform(${read('MIN')}, ${read('MAX')})`

    case 'compare': {
      const operator = COMPARISON[String(node.fields.OP ?? 'EQ')] ?? '=='
      return `(${read('A')}) ${operator} (${read('B')})`
    }

    case 'logic_op': {
      const operator = String(node.fields.OP ?? 'AND') === 'OR' ? 'or' : 'and'
      return `(${read('A')}) ${operator} (${read('B')})`
    }

    case 'not':
      return `(not (${read('A')}))`

    case 'bool':
      return pyBool(node.fields.BOOL)

    case 'text':
      return pyString(node.fields.TEXT)

    case 'join':
      return `(${read('A')}) + (${read('B')})`

    case 'length':
      return `len(${read('TEXT')})`

    case 'contains':
      return `(${read('PART')}) in (${read('TEXT')})`

    case 'get_var': {
      const name = node.fields.VAR
      if (typeof name !== 'string' || name.length === 0) {
        reportOnce(context, `var:${node.id}`, {
          severity: 'error',
          message: `「${definition.label}」还没有选择变量`,
          nodeId: node.id,
        })
        return fallbackForOutput(node, portId)
      }
      return name
    }

    case 'get_position': {
      const actor = String(node.fields.ACTOR ?? '0')
      if (actor === '0') {
        reportOnce(context, `position:${node.id}`, {
          severity: 'warning',
          message: `「${definition.label}」还没有选择对象（当前是占位值 0）`,
          nodeId: node.id,
        })
        return fallbackForOutput(node, portId)
      }
      const index = portId === 'Y' ? 1 : portId === 'Z' ? 2 : 0
      return `ctx.position(${pyString(actor)})[${index}]`
    }

    default:
      reportOnce(context, `not-a-value:${node.id}`, {
        severity: 'error',
        message: `「${definition.label}」没有可作为数据输出的值`,
        nodeId: node.id,
      })
      return fallbackForOutput(node, portId)
  }
}
