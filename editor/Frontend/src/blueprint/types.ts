/** 蓝图文档与存储层共享的类型。 */

export interface BlueprintSummary {
  /** 稳定 ID；前端新建时形如 `bp-<时间戳>-<随机>`。 */
  id: string
  /** 显示名，默认「蓝图 N」。 */
  name: string
  /** 最近一次保存的毫秒时间戳。 */
  updated_at: number
}

export interface BlueprintDocument extends BlueprintSummary {
  /** 所属场景句柄（coronaNative 的场景 ID）。 */
  scene: number
  /** Blockly serialization JSON，原样存取，引擎侧不解析。 */
  blocks: Record<string, unknown>
}

export interface ActorOption {
  id: number
  name: string
}

export type IssueLevel = 'error' | 'warning'

export interface BlockingIssue {
  level: IssueLevel
  message: string
  blockId?: string
}

/** 存储实际落在哪里：引擎桥接、localStorage，或仅本次会话的内存。 */
export type StorageBackend = 'bridge' | 'local' | 'memory'
