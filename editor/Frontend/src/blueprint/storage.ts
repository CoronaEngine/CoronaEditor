/**
 * Blueprint documents live in the project or, without one, in the page.
 *
 * Editor documents use the same Python RPC client as project operations.
 */
import { hasEditorRpc } from '../editorRpc'
import { request as hostRequest } from '../corona'
import { sanitizeDocument, sanitizeSummary } from './documents'
import { installCatalog } from './nodes/definitions'
import { createId } from './ids'
import type {
  BlueprintDocument,
  BlueprintGraph,
  BlueprintSummary,
  BlueprintVariable,
  StorageBackend,
} from './types'

export const STORAGE_KEY = 'corona.blueprints.v2'

export type Backend = StorageBackend
export type RequestFn = (name: string, payload?: unknown) => Promise<unknown>

export interface StoredDocument {
  name: string
  graph: BlueprintGraph
  variables: BlueprintVariable[]
}

export interface LoadedDocument {
  document: BlueprintDocument
  source_stale: boolean
  revision?: string
  hasSource?: boolean
}

/** 生成器在 Python 侧：预览只发图，源码随结果回来。 */
export interface RenderDiagnostic {
  severity: 'error' | 'warning'
  message: string
  node_id?: string | null
}

export interface RenderResult {
  source: string
  line_map: { line: number; node_id: string }[]
  diagnostics: RenderDiagnostic[]
  ok: boolean
  handler_count: number
}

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

function hostRequestOrNull(): RequestFn | null {
  return hasEditorRpc() ? hostRequest : null
}

export class BlueprintStore {
  /** 构造时定下的能力：有宿主走 signal，否则 local/memory。 */
  readonly transport: Backend
  /** 最近一次 `resolve()` 的结果，界面用它显示"文档存在哪"。 */
  backend: Backend

  private readonly request: RequestFn | null
  private readonly storage: Storage | null
  private readonly memory = new Map<number, BlueprintDocument[]>()
  private readonly revisions = new Map<string, string>()
  private readonly resolved = new Map<number, Backend>()

  constructor(options: { request?: RequestFn; storage?: Storage | null } = {}) {
    const injected = options.request ?? null
    this.request = injected ?? hostRequestOrNull()
    this.storage = options.storage === undefined ? safeLocalStorage() : options.storage
    this.transport = this.request ? 'signal' : this.storage ? 'local' : 'memory'
    this.backend = this.transport
  }

  async loadCatalog(): Promise<string> {
    return installCatalog(this.request
      ? await this.request('blueprint.catalog', {})
      : __BLUEPRINT_CATALOG__)
  }

  /**
   * Which backend this scene really uses.
   *
   * A blueprint belongs to a project scene; the page only knows the bridge's per-process
   * handle, so it asks the existing `project.current` signal whether the open project owns
   * this scene. No error code is interpreted for this: the service-side refusals stay
   * guards for direct callers.
   */
  async resolve(scene: number): Promise<Backend> {
    const cached = this.resolved.get(scene)
    if (cached === 'signal') return cached
    if (this.transport !== 'signal' || !this.request) {
      this.resolved.set(scene, this.transport)
      this.backend = this.transport
      return this.transport
    }
    let backend: Backend = 'signal'
    try {
      const current = await this.request('project.current', {})
      const record = isRecord(current) ? current : null
      backend = record && record.scene === scene ? 'signal' : this.storage ? 'local' : 'memory'
    } catch {
      backend = this.storage ? 'local' : 'memory'
    }
    // 只缓存"确定属于工程"的结果；其余每次重探，工程打开后同一句柄能恢复。
    if (backend === 'signal') this.resolved.set(scene, backend)
    else this.resolved.delete(scene)
    this.backend = backend
    return backend
  }

  async list(scene: number): Promise<BlueprintSummary[]> {
    const backend = await this.resolve(scene)
    if (backend === 'signal' && this.request) {
      const data = await this.request('blueprint.list', { scene })
      const rows = isRecord(data) && Array.isArray(data.documents) ? data.documents : []
      return rows
        .map((row) => sanitizeSummary(row))
        .filter((row): row is BlueprintSummary => row !== null)
    }
    return this.readAll()
      .get(scene)
      ?.map(({ id, name, updated_at }) => ({ id, name, updated_at })) ?? []
  }

  revision(scene: number, id: string) {
    return this.revisions.get(scene + ':' + id)
  }

  acceptRevision(scene: number, id: string, revision: string) {
    this.revisions.set(scene + ':' + id, revision)
  }

  async get(scene: number, id: string, preview = false): Promise<LoadedDocument | null> {
    const backend = await this.resolve(scene)
    if (backend === 'signal' && this.request) {
      const data = await this.request('blueprint.get', { scene, id })
      const document = sanitizeDocument({ ...(isRecord(data) ? data : {}), scene })
      if (!document) return null
      const revision = isRecord(data) && typeof data.revision === 'string' ? data.revision : undefined
      if (!preview && revision) this.acceptRevision(scene, id, revision)
      return { document, revision, source_stale: isRecord(data) && Boolean(data.source_stale),
        hasSource: isRecord(data) && Boolean(data.source) }
    }
    const found = (this.readAll().get(scene) ?? []).find((item) => item.id === id) ?? null
    return found ? { document: found, source_stale: false } : null
  }

  async save(
    scene: number,
    id: string | null,
    doc: StoredDocument,
  ): Promise<{ id: string; updated_at: number }> {
    const backend = await this.resolve(scene)
    if (backend === 'signal' && this.request) {
      const targetId = id ?? createId('bp')
      const key = scene + ':' + targetId
      const revision = this.revisions.get(key)
      const result = await this.request('blueprint.save', {
        ...(revision ? { revision } : {}),
        scene,
        id: targetId,
        name: doc.name,
        graph: doc.graph,
        variables: doc.variables,
      })
      const record = isRecord(result) ? result : {}
      if (typeof record.revision === 'string') this.revisions.set(key, record.revision)
      return {
        id: typeof record.id === 'string' && record.id ? record.id : targetId,
        updated_at:
          typeof record.updated_at === 'number' ? record.updated_at : Date.now(),
      }
    }

    const all = this.readAll()
    const documents = all.get(scene) ?? []
    const targetId = id ?? createId('bp')
    const record: BlueprintDocument = {
      id: targetId,
      name: doc.name,
      scene,
      updated_at: Date.now(),
      variables: doc.variables,
      graph: doc.graph,
    }
    const index = documents.findIndex((item) => item.id === targetId)
    if (index >= 0) documents[index] = record
    else documents.push(record)
    all.set(scene, documents)
    this.persist(all)
    return { id: targetId, updated_at: record.updated_at }
  }

  /** 编译预览：不写盘，源码由 Python 侧生成器返回。 */
  async render(
    scene: number,
    doc: { id?: string | null; name: string; graph: BlueprintGraph; variables: BlueprintVariable[] },
  ): Promise<RenderResult> {
    const backend = await this.resolve(scene)
    if (backend === 'signal' && this.request) {
      const result = await this.request('blueprint.render', {
        scene,
        id: doc.id ?? null,
        name: doc.name,
        graph: doc.graph,
        variables: doc.variables,
      })
      const record = isRecord(result) ? result : {}
      return {
        source: typeof record.source === 'string' ? record.source : '',
        line_map: Array.isArray(record.line_map)
          ? record.line_map.filter(
              (entry): entry is { line: number; node_id: string } =>
                isRecord(entry) && typeof entry.line === 'number' && typeof entry.node_id === 'string',
            )
          : [],
        diagnostics: Array.isArray(record.diagnostics)
          ? (record.diagnostics as RenderDiagnostic[])
          : [],
        ok: record.ok === true,
        handler_count: typeof record.handler_count === 'number' ? record.handler_count : 0,
      }
    }
    throw new Error('当前场景不在工程里，无法生成预览')
  }

  async remove(scene: number, id: string): Promise<void> {
    const backend = await this.resolve(scene)
    if (backend === 'signal' && this.request) {
      const key = scene + ':' + id
      const revision = this.revisions.get(key)
      await this.request('blueprint.delete', { scene, id, ...(revision ? { revision } : {}) })
      this.revisions.delete(key)
      return
    }
    const all = this.readAll()
    const documents = all.get(scene)
    if (!documents) return
    const kept = documents.filter((item) => item.id !== id)
    if (kept.length === documents.length) return
    all.set(scene, kept)
    this.persist(all)
  }

  /** 读全部场景；坏 JSON 直接放弃该键，不让脏数据卡住页面。 */
  private readAll(): Map<number, BlueprintDocument[]> {
    const result = new Map<number, BlueprintDocument[]>()
    if (this.backend === 'memory' || this.storage === null) {
      for (const [scene, documents] of this.memory) result.set(scene, [...documents])
      return result
    }
    let text: string | null = null
    try {
      text = this.storage.getItem(STORAGE_KEY)
    } catch {
      return result
    }
    if (!text) return result

    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      try {
        this.storage.removeItem(STORAGE_KEY)
      } catch {
        // 清不掉也不影响后续读写，保持静默。
      }
      return result
    }
    if (!isRecord(parsed)) return result

    for (const [key, value] of Object.entries(parsed)) {
      const scene = Number(key)
      if (!Number.isInteger(scene) || scene < 0 || !Array.isArray(value)) continue
      result.set(
        scene,
        value
          .map((item) => sanitizeDocument(item))
          .filter((item): item is BlueprintDocument => item !== null),
      )
    }
    return result
  }

  private persist(all: Map<number, BlueprintDocument[]>): void {
    if (this.storage === null || this.backend === 'memory') {
      this.memory.clear()
      for (const [scene, documents] of all) this.memory.set(scene, documents)
      return
    }
    const payload: Record<string, BlueprintDocument[]> = {}
    for (const [scene, documents] of all) payload[String(scene)] = documents
    try {
      this.storage.setItem(STORAGE_KEY, JSON.stringify(payload))
    } catch {
      // 配额满或被拒：退到内存，至少本次会话不丢内容。
      this.backend = 'memory'
      this.memory.clear()
      for (const [scene, documents] of all) this.memory.set(scene, documents)
    }
  }
}
