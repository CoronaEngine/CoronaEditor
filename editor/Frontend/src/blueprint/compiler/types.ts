/** 编译器对外暴露的结果类型。 */
export interface CompileDiagnostic {
  severity: 'error' | 'warning'
  message: string
  /** 出问题的节点；全局问题（例如缺事件节点）没有这个字段。 */
  nodeId?: string
}

export interface LineMapEntry {
  /** 生成源码里的 1-based 行号。 */
  line: number
  nodeId: string
}

export interface CompiledScript {
  source: string
  diagnostics: CompileDiagnostic[]
  lineMap: LineMapEntry[]
  /** 没有 error 级诊断时为 true。 */
  ok: boolean
  /** 生成的事件处理函数数量。 */
  handlerCount: number
}

import type { BlueprintVariable } from '../types'

export interface CompileMeta {
  id: string
  name: string
  /** 文档级变量；生成成模块级全局变量。 */
  variables?: BlueprintVariable[]
}
