import { nodeDefinition, nodePort } from '../nodes/definitions'
import { inspectGraph } from '../nodes/graph'
import type { BlueprintEdge, BlueprintGraph, BlueprintNode } from '../types'
import { inputExpr, reportOnce, type ExpressionContext } from './expressions'
import { pyBool, pyNumber, pyString } from './pyLiteral'
import type { CompileDiagnostic, CompileMeta, CompiledScript, LineMapEntry } from './types'

const INDENT = '    '

type EventNodeType = 'on_start' | 'on_tick' | 'on_key_down' | 'on_key_up'
type EventKind = 'start' | 'tick' | 'key_down' | 'key_up'

const EVENT_KIND: Record<EventNodeType, EventKind> = {
  on_start: 'start',
  on_tick: 'tick',
  on_key_down: 'key_down',
  on_key_up: 'key_up',
}

const EVENT_KINDS: EventKind[] = ['start', 'tick', 'key_down', 'key_up']

interface SourceLine {
  text: string
  nodeId?: string
}

class SourceWriter {
  private readonly lines: SourceLine[] = []

  push(text = '', nodeId?: string): void {
    this.lines.push({ text, nodeId })
  }

  get length(): number {
    return this.lines.length
  }

  entries(): SourceLine[] {
    return this.lines
  }
}

function isEventType(type: string): type is EventNodeType {
  return type in EVENT_KIND
}

/**
 * 节点图 → Python 源码。
 *
 * 纯函数：不依赖 Vue、不依赖引擎。执行流编译成语句，数据流内联成表达式；
 * 每个事件节点生成一个处理函数，最后汇总成 `HANDLERS` 分派表。
 */
export function compileGraph(graph: BlueprintGraph, meta: CompileMeta): CompiledScript {
  const variables = meta.variables ?? []
  const diagnostics: CompileDiagnostic[] = inspectGraph(graph, {
    variables: new Set(variables.map((variable) => variable.name)),
  }).map((issue) => ({
    severity: issue.level,
    message: issue.message,
    nodeId: issue.nodeId,
  }))

  const nodes = new Map<string, BlueprintNode>(graph.nodes.map((node) => [node.id, node]))
  const execOut = new Map<string, BlueprintEdge>()
  const dataEdges = new Map<string, BlueprintEdge>()
  const context: ExpressionContext = {
    nodes,
    dataEdges,
    diagnostics,
    flags: { math: false, random: false },
    reported: new Set(),
  }

  for (const edge of graph.edges) {
    const source = nodes.get(edge.source)
    if (!source) continue
    const port = nodePort(source.type, edge.sourcePort, 'output')
    if (!port) continue
    if (port.type === 'exec') {
      const key = `${edge.source}:${edge.sourcePort}`
      if (execOut.has(key)) {
        diagnostics.push({
          severity: 'error',
          message: '执行输出只能接一条线；多余的连线不会编译',
          nodeId: edge.source,
        })
      } else {
        execOut.set(key, edge)
      }
    } else {
      dataEdges.set(`${edge.target}:${edge.targetPort}`, edge)
    }
  }

  const nextOf = (nodeId: string, port: string): string | null =>
    execOut.get(`${nodeId}:${port}`)?.target ?? null

  /** 处理函数里会写到的变量：先收集，`global` 才能写在函数体第一行。 */
  const collectWrittenVariables = (startId: string | null): Set<string> => {
    const written = new Set<string>()
    if (!startId) return written
    const seen = new Set<string>()
    const stack = [startId]
    while (stack.length > 0) {
      const currentId = stack.pop()
      if (currentId === undefined || seen.has(currentId)) continue
      seen.add(currentId)
      const current = nodes.get(currentId)
      if (!current) continue
      if (
        (current.type === 'set_var' || current.type === 'change_var') &&
        typeof current.fields.VAR === 'string' &&
        current.fields.VAR.length > 0
      ) {
        written.add(current.fields.VAR)
      }
      for (const candidate of graph.edges) {
        if (candidate.source !== currentId) continue
        const port = nodePort(current.type, candidate.sourcePort, 'output')
        if (port?.type === 'exec') stack.push(candidate.target)
      }
    }
    return written
  }

  const variableName = (node: BlueprintNode, label: string): string | null => {
    const value = node.fields.VAR
    if (typeof value !== 'string' || value.length === 0) {
      diagnostics.push({ severity: 'error', message: `「${label}」还没有选择变量`, nodeId: node.id })
      return null
    }
    return value
  }

  const body = new SourceWriter()

  function emitAction(node: BlueprintNode, indent: number): void {
    const pad = INDENT.repeat(indent)
    const definition = nodeDefinition(node.type)
    if (!definition) {
      diagnostics.push({
        severity: 'error',
        message: `未知的节点类型「${node.type}」`,
        nodeId: node.id,
      })
      return
    }
    const read = (port: string): string => inputExpr(context, node, port, new Set([node.id]))

    const actor = (): string => {
      const value = node.fields.ACTOR
      if (value === undefined || String(value) === '0') {
        reportOnce(context, `actor:${node.id}`, {
          severity: 'warning',
          message: `「${definition.label}」还没有选择对象（当前是占位值 0）`,
          nodeId: node.id,
        })
        return '""'
      }
      return pyString(String(value))
    }

    switch (node.type) {
      case 'move_actor':
        body.push(`${pad}ctx.move_actor(${actor()}, ${read('DX')}, ${read('DY')}, ${read('DZ')})`, node.id)
        return
      case 'set_position':
        body.push(`${pad}ctx.set_position(${actor()}, ${read('X')}, ${read('Y')}, ${read('Z')})`, node.id)
        return
      case 'set_rotation':
        body.push(
          `${pad}ctx.set_rotation(${actor()}, ${read('PITCH')}, ${read('YAW')}, ${read('ROLL')})`,
          node.id,
        )
        return
      case 'set_scale':
        body.push(`${pad}ctx.set_scale(${actor()}, ${read('SX')}, ${read('SY')}, ${read('SZ')})`, node.id)
        return
      case 'set_visible':
        body.push(`${pad}ctx.set_visible(${actor()}, ${pyBool(node.fields.VISIBLE)})`, node.id)
        return
      case 'create_actor':
        body.push(
          `${pad}ctx.create_actor(${pyString(node.fields.MODEL)}, ${read('X')}, ${read('Y')}, ${read('Z')})`,
          node.id,
        )
        return
      case 'destroy_actor':
        body.push(`${pad}ctx.destroy_actor(${actor()})`, node.id)
        return
      case 'switch_camera':
        body.push(`${pad}ctx.switch_camera(${pyNumber(node.fields.CAMERA_INDEX, 0)})`, node.id)
        return
      case 'play_animation':
        body.push(
          `${pad}ctx.play_animation(${actor()}, ${pyString(node.fields.CLIP ?? '')}, ${read('BLEND')})`,
          node.id,
        )
        return
      case 'play_sound': {
        const source = String(node.fields.SOURCE ?? '')
        const sourceExpr = source.length > 0 && source !== '0' ? pyString(source) : '""'
        body.push(
          `${pad}ctx.play_sound(${pyString(node.fields.PATH ?? '')}, ${sourceExpr}, ${pyBool(node.fields.LOOP)}, ${read('VOLUME')})`,
          node.id,
        )
        return
      }
      case 'log':
        body.push(`${pad}ctx.log(${read('TEXT')})`, node.id)
        return
      case 'wait':
        body.push(`${pad}yield from ctx.wait(${read('SECONDS')})`, node.id)
        return
      case 'set_var': {
        const name = variableName(node, definition.label)
        if (!name) return
        const declared = variables.find((variable) => variable.name === name)
        const connected = context.dataEdges.get(`${node.id}:VALUE`) !== undefined
        const value = connected
          ? read('VALUE')
          : literalForType(node.fields.VALUE, declared?.type)
        body.push(`${pad}${name} = ${value}`, node.id)
        return
      }
      case 'change_var': {
        const name = variableName(node, definition.label)
        if (!name) return
        const operator = String(node.fields.OP ?? 'ADD')
        const sign = operator === 'SUB' ? '-' : operator === 'MUL' ? '*' : '+'
        body.push(`${pad}${name} = ${name} ${sign} (${read('VALUE')})`, node.id)
        return
      }
      default:
        diagnostics.push({
          severity: 'error',
          message: `「${definition.label}」不能直接执行`,
          nodeId: node.id,
        })
    }
  }

  /** 返回实际写入的语句行数（用于决定要不要补 `pass`）。 */
  function emitChain(
    startId: string | null,
    indent: number,
    insideLoop: boolean,
    ancestors: Set<string>,
  ): number {
    const pad = INDENT.repeat(indent)
    const seen = new Set<string>()
    let emitted = 0
    let currentId = startId

    while (currentId !== null) {
      if (seen.has(currentId) || ancestors.has(currentId)) {
        diagnostics.push({
          severity: 'error',
          message: '执行流成环，已停止展开',
          nodeId: currentId,
        })
        break
      }
      seen.add(currentId)

      const node = nodes.get(currentId)
      if (!node) break
      const definition = nodeDefinition(node.type)
      if (!definition) {
        diagnostics.push({ severity: 'error', message: `未知的节点类型「${node.type}」`, nodeId: node.id })
        break
      }
      if (definition.category === 'events') {
        diagnostics.push({
          severity: 'error',
          message: '事件节点不能接在其它节点的执行流后面',
          nodeId: node.id,
        })
        break
      }

      const read = (port: string): string => inputExpr(context, node, port, new Set([node.id]))
      const chainAncestors = new Set([...ancestors, ...seen])

      switch (node.type) {
        case 'branch': {
          body.push(`${pad}if ${read('COND')}:`, node.id)
          emitted += 1
          const thenId = nextOf(node.id, 'then')
          const thenLines = thenId ? emitChain(thenId, indent + 1, insideLoop, chainAncestors) : 0
          if (thenLines === 0) body.push(`${pad}${INDENT}pass`)
          const elseId = nextOf(node.id, 'else')
          if (elseId) {
            body.push(`${pad}else:`)
            const elseLines = emitChain(elseId, indent + 1, insideLoop, chainAncestors)
            if (elseLines === 0) body.push(`${pad}${INDENT}pass`)
          }
          return emitted
        }

        case 'repeat': {
          body.push(`${pad}for _ in range(int(${read('TIMES')})):`, node.id)
          emitted += 1
          const bodyId = nextOf(node.id, 'body')
          const bodyLines = bodyId ? emitChain(bodyId, indent + 1, true, chainAncestors) : 0
          if (bodyLines === 0) body.push(`${pad}${INDENT}pass`)
          currentId = nextOf(node.id, 'done')
          continue
        }

        case 'while': {
          body.push(`${pad}while ${read('COND')}:`, node.id)
          emitted += 1
          const bodyId = nextOf(node.id, 'body')
          const bodyLines = bodyId ? emitChain(bodyId, indent + 1, true, chainAncestors) : 0
          if (bodyLines === 0) body.push(`${pad}${INDENT}pass`)
          currentId = nextOf(node.id, 'done')
          continue
        }

        case 'break':
          if (!insideLoop) {
            diagnostics.push({
              severity: 'error',
              message: '「跳出循环」只能放在循环体里',
              nodeId: node.id,
            })
            return emitted
          }
          body.push(`${pad}break`, node.id)
          emitted += 1
          return emitted

        default: {
          const before = body.length
          emitAction(node, indent)
          if (body.length > before) emitted += 1
          currentId = nextOf(node.id, 'then')
          continue
        }
      }
    }

    return emitted
  }

  const handlerNames: Record<EventKind, string[]> = {
    start: [],
    tick: [],
    key_down: [],
    key_up: [],
  }
  const counters: Record<EventKind, number> = { start: 0, tick: 0, key_down: 0, key_up: 0 }

  const eventNodes = graph.nodes.filter((node) => isEventType(node.type))
  if (variables.length > 0) {
    body.push('# ---- 变量 ---------------------------------------------------------------')
    for (const variable of variables) {
      body.push(`${variable.name} = ${pyVariable(variable.value)}`)
    }
    body.push('')
  }
  if (eventNodes.length > 0) {
    body.push('# ---- 事件处理 -----------------------------------------------------------')
  }

  let emittedHandlers = 0
  for (const node of eventNodes) {
    if (!isEventType(node.type)) continue
    const kind = EVENT_KIND[node.type]
    const definition = nodeDefinition(node.type)
    if (!definition) continue

    counters[kind] += 1
    const name = `${kind}_${counters[kind]}`
    handlerNames[kind].push(name)

    const signature = kind === 'tick' ? '(ctx, dt)' : kind === 'key_down' || kind === 'key_up' ? '(ctx, event)' : '(ctx)'
    const startId = nextOf(node.id, 'then')
    const written = collectWrittenVariables(startId)
    if (emittedHandlers > 0) body.push('')
    body.push(`# @node ${node.id} ${definition.label}`)
    body.push(`def ${name}${signature}:`)
    if (written.size > 0) body.push(`${INDENT}global ${[...written].sort().join(', ')}`)

    let prefix = 0
    if (kind === 'key_down' || kind === 'key_up') {
      body.push(`${INDENT}if event.get("code") != ${pyString(node.fields.KEY ?? '')}:`)
      body.push(`${INDENT}${INDENT}return`)
      prefix = 2
    }

    const bodyLines = startId ? emitChain(startId, 1, false, new Set()) : 0
    if (bodyLines === 0 && prefix === 0) body.push(`${INDENT}pass`)
    emittedHandlers += 1
  }

  body.push('')
  body.push('HANDLERS = {')
  for (const kind of EVENT_KINDS) {
    body.push(`    "${kind}": [${handlerNames[kind].join(', ')}],`)
  }
  body.push('}')

  const imports: string[] = []
  if (context.flags.math) imports.push('import math')
  if (context.flags.random) imports.push('import random')
  const importBlock = imports.length > 0 ? [...imports, ''] : []

  // 头部固定 8 行（注释 3 + 空行 + id + name + line_map + 空行），imports 在 map 之后、
  // 变量之前。行号按最终文件算，__line_map__ 才能把 traceback 映射回节点。
  const headerLineCount = 8 + importBlock.length
  const bodyEntries = body.entries()
  const lineMap: LineMapEntry[] = bodyEntries.flatMap((entry, index) =>
    entry.nodeId ? [{ line: headerLineCount + index + 1, nodeId: entry.nodeId }] : [],
  )
  const mapEntries = lineMap
    .map((entry) => `${entry.line}: ${JSON.stringify(entry.nodeId)}`)
    .join(', ')

  const header: string[] = [
    '# Generated by the Corona editor blueprint compiler (v2).',
    `# Blueprint: ${meta.name} · ${meta.id}`,
    '# 在编辑器里改图；保存会重写本文件，手改内容会被覆盖。',
    '',
    `__blueprint_id__ = ${pyString(meta.id)}`,
    `__blueprint_name__ = ${pyString(meta.name)}`,
    `__line_map__ = {${mapEntries}}`,
    '',
    ...importBlock,
  ]
  const source = [...header, ...bodyEntries.map((entry) => entry.text)]
    .join('\n')
    .concat('\n')

  const hasError = diagnostics.some((diagnostic) => diagnostic.severity === 'error')
  return {
    source,
    diagnostics,
    lineMap,
    ok: !hasError,
    handlerCount: EVENT_KINDS.reduce((sum, kind) => sum + handlerNames[kind].length, 0),
  }
}

function pyVariable(value: string | number | boolean): string {
  if (typeof value === 'boolean') return value ? 'True' : 'False'
  if (typeof value === 'number') return pyNumber(value)
  return pyString(value)
}

/** 未连线的字面量按变量声明的类型写，避免把数字存成字符串。 */
function literalForType(
  value: string | number | undefined,
  type: 'number' | 'text' | 'bool' | undefined,
): string {
  if (type === 'number') return pyNumber(value, 0)
  if (type === 'bool') return pyBool(value)
  return pyString(value ?? '')
}
