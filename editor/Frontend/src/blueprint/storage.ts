import { createId, sanitizeDocument, sanitizeSummary } from './documents'
import type {
  BlueprintDocument,
  BlueprintSummary,
  StorageBackend,
} from './types'

export const STORAGE_KEY = 'corona.blueprints.v1'

const BRIDGE_METHODS = [
  'blueprint.list',
  'blueprint.get',
  'blueprint.save',
  'blueprint.delete',
] as const

type BridgeFunction = (...args: unknown[]) => unknown
type Bridge = Record<string, unknown>
type SavedDocument = { name: string; blocks: Record<string, unknown> }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function safeLocalStorage(): Storage | null {
  try {
    const storage = globalThis.localStorage
    if (!storage) return null
    const probe = '__corona_blueprint_probe__'
    storage.setItem(probe, '1')
    storage.removeItem(probe)
    return storage
  } catch {
    return null
  }
}

/** `window.coronaNative`，页面在普通浏览器里打开时不存在。 */
function hostBridge(): Bridge | null {
  const native = (globalThis as unknown as { coronaNative?: unknown }).coronaNative
  return isRecord(native) ? native : null
}

function bridgeMethod(bridge: Bridge, name: string): BridgeFunction | null {
  const value = bridge[name]
  return typeof value === 'function' ? (value as BridgeFunction) : null
}

/**
 * 蓝图存储门面。
 *
 * 引擎侧 `blueprint.*` 四个方法齐全时走桥接，否则整体回退 localStorage；
 * localStorage 不可用（隐私模式等）时再退到内存。调用全部同步，和现有 SDK 桥一致。
 */
export class BlueprintStore {
  readonly backend: StorageBackend
  private readonly bridge: Bridge | null
  private readonly storage: Storage | null
  private readonly memory = new Map<number, BlueprintDocument[]>()

  constructor(options: { bridge?: Bridge | null; storage?: Storage | null } = {}) {
    const candidate = options.bridge === undefined ? hostBridge() : options.bridge
    const complete =
      candidate !== null && BRIDGE_METHODS.every((name) => bridgeMethod(candidate, name) !== null)
    this.bridge = complete ? candidate : null
    this.storage = options.storage === undefined ? safeLocalStorage() : options.storage
    this.backend = this.bridge !== null ? 'bridge' : this.storage !== null ? 'local' : 'memory'
  }

  list(scene: number): BlueprintSummary[] {
    if (this.backend === 'bridge') {
      const call = bridgeMethod(this.bridge!, 'blueprint.list')!
      const raw = call(scene)
      if (!Array.isArray(raw)) return []
      return raw
        .map((item) => sanitizeSummary(item))
        .filter((item): item is BlueprintSummary => item !== null)
    }
    return (this.readAll()[scene] ?? []).map(({ id, name, updated_at: updatedAt }) => ({
      id,
      name,
      updated_at: updatedAt,
    }))
  }

  get(scene: number, id: string): BlueprintDocument | null {
    if (this.backend === 'bridge') {
      const call = bridgeMethod(this.bridge!, 'blueprint.get')!
      const raw = call(scene, id)
      return sanitizeDocument(raw)
    }
    return (this.readAll()[scene] ?? []).find((document) => document.id === id) ?? null
  }

  /** 传 `null` 表示新建；返回实际使用的文档 ID。 */
  save(scene: number, id: string | null, document: SavedDocument): string {
    if (this.backend === 'bridge') {
      const call = bridgeMethod(this.bridge!, 'blueprint.save')!
      const saved = call(scene, id, { name: document.name, blocks: document.blocks })
      return typeof saved === 'string' && saved.length > 0 ? saved : (id ?? '')
    }

    const all = this.readAll()
    const documents = all[scene] ?? []
    const targetId = id ?? createId()
    const record: BlueprintDocument = {
      id: targetId,
      name: document.name,
      scene,
      updated_at: Date.now(),
      blocks: document.blocks,
    }
    const index = documents.findIndex((item) => item.id === targetId)
    if (index >= 0) documents[index] = record
    else documents.push(record)
    all[scene] = documents
    this.writeAll(all)
    return targetId
  }

  remove(scene: number, id: string): void {
    if (this.backend === 'bridge') {
      bridgeMethod(this.bridge!, 'blueprint.delete')!(scene, id)
      return
    }
    const all = this.readAll()
    const documents = all[scene]
    if (!documents) return
    all[scene] = documents.filter((document) => document.id !== id)
    this.writeAll(all)
  }

  /** 读全部场景的文档；坏 JSON 直接放弃该键，不让脏数据卡住页面。 */
  private readAll(): Record<number, BlueprintDocument[]> {
    if (this.backend === 'memory') {
      return Object.fromEntries([...this.memory].map(([scene, documents]) => [scene, documents]))
    }
    const result: Record<number, BlueprintDocument[]> = {}
    let text: string | null = null
    try {
      text = this.storage!.getItem(STORAGE_KEY)
    } catch {
      return result
    }
    if (!text) return result

    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      try {
        this.storage!.removeItem(STORAGE_KEY)
      } catch {
        // 清不掉也不影响后续读写，保持静默。
      }
      return result
    }
    if (!isRecord(parsed)) return result

    for (const [key, value] of Object.entries(parsed)) {
      const scene = Number(key)
      if (!Number.isInteger(scene) || scene < 0 || !Array.isArray(value)) continue
      result[scene] = value
        .map((item) => sanitizeDocument(item))
        .filter((item): item is BlueprintDocument => item !== null)
    }
    return result
  }

  private writeAll(all: Record<number, BlueprintDocument[]>): void {
    if (this.backend === 'memory') {
      this.memory.clear()
      for (const [scene, documents] of Object.entries(all)) {
        this.memory.set(Number(scene), documents)
      }
      return
    }
    const payload: Record<string, BlueprintDocument[]> = {}
    for (const [scene, documents] of Object.entries(all)) {
      payload[scene] = documents
    }
    try {
      this.storage!.setItem(STORAGE_KEY, JSON.stringify(payload))
    } catch {
      // 配额满或写入被拒时退回内存，至少本次会话不丢内容。
      this.memory.clear()
      for (const [scene, documents] of Object.entries(all)) {
        this.memory.set(Number(scene), documents)
      }
    }
  }
}
