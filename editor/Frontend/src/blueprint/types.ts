/** 蓝图文档、节点图与存储层共享的类型。 */

export interface BlueprintSummary {
  /** 稳定 ID；前端新建时形如 `bp-<时间戳>-<随机>`。 */
  id: string
  /** 显示名，默认「蓝图 N」。 */
  name: string
  /** 最近一次保存的毫秒时间戳。 */
  updated_at: number
}

/** 节点端口的数据类型；exec 是执行流，其余是数据流。 */
export type PortType = 'exec' | 'number' | 'text' | 'boolean' | 'any'

export interface NodePortDef {
  id: string
  label: string
  type: PortType
  objectType?: string
  /** 数据输入未连线时使用的字面量。 */
  default?: string | number
}

export type NodeFieldKind = 'number' | 'text' | 'select' | 'key' | 'actor' | 'camera' | 'variable'

export interface NodeFieldOption {
  value: string
  label: string
}

/** 节点上的固定参数（对象选择、运算符号、按键等）。 */
export interface NodeFieldDef {
  id: string
  kind: NodeFieldKind
  label: string
  options?: NodeFieldOption[]
  default: string | number
}

export interface NodeDefinition {
  source: 'python' | 'engine'
  member?: string
  type: string
  label: string
  category: string
  tooltip?: string
  inputs: NodePortDef[]
  outputs: NodePortDef[]
  fields?: NodeFieldDef[]
}

export interface BlueprintNode {
  id: string
  type: string
  position: { x: number; y: number }
  /** 固定参数 + 数据输入的字面量，键与端口/字段的 id 一致。 */
  fields: Record<string, string | number>
}

export interface BlueprintEdge {
  id: string
  source: string
  sourcePort: string
  target: string
  targetPort: string
}

export interface BlueprintGraph {
  version: number
  nodes: BlueprintNode[]
  edges: BlueprintEdge[]
}

/** 文档级变量：生成 Python 时变成模块级全局变量。 */
export interface BlueprintVariable {
  name: string
  value: string | number | boolean
  type: 'number' | 'text' | 'bool'
}

export interface BlueprintDocument extends BlueprintSummary {
  /** 所属场景句柄（coronaNative 的场景 ID）。 */
  scene: number
  /** 模块级变量；与 `graph` 同级存放，不塞进图里。 */
  variables: BlueprintVariable[]
  graph: BlueprintGraph
}

export type IssueLevel = 'error' | 'warning'

export interface BlockingIssue {
  level: IssueLevel
  message: string
  nodeId?: string
}

/** 存储实际落在哪里：引擎信号通道、localStorage，或仅本次会话的内存。 */
export type StorageBackend = 'signal' | 'local' | 'memory'

/** 编译诊断：生成器在 Python 侧，诊断随 render/save 的结果回到页面。 */
export interface CompileDiagnostic {
  severity: 'error' | 'warning'
  message: string
  nodeId?: string
}

/** 页面展示用的生成结果（源码 + 行号映射 + 诊断）。 */
export interface CompiledScript {
  source: string
  diagnostics: CompileDiagnostic[]
  lineMap: { line: number; nodeId: string }[]
  ok: boolean
  handlerCount: number
}
