import { blockLabel, EVENT_BLOCK_IDS } from './catalog'
import type { BlockingIssue, BlueprintDocument, BlueprintSummary } from './types'

const ID_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz'
const EVENT_ID_SET = new Set<string>(EVENT_BLOCK_IDS)

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** `bp-<base36 时间戳>-<6 位随机>`，足够稳定且不依赖 crypto。 */
export function createId(now: number = Date.now(), random: () => number = Math.random): string {
  let tail = ''
  for (let index = 0; index < 6; index += 1) {
    tail += ID_ALPHABET[Math.floor(random() * ID_ALPHABET.length) % ID_ALPHABET.length]
  }
  return `bp-${now.toString(36)}-${tail}`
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
    id: createId(),
    name: nextName(existing),
    scene,
    updated_at: Date.now(),
    // 与 Blockly.serialization.workspaces.save() 的产物同构。
    blocks: { blocks: { languageVersion: 0, blocks: [] } },
  }
}

/** 校验一条外部数据是不是蓝图文档；脏数据返回 null，由调用方丢弃。 */
export function sanitizeDocument(raw: unknown): BlueprintDocument | null {
  if (!isRecord(raw)) return null
  const { id, name, scene, updated_at: updatedAt, blocks } = raw
  if (typeof id !== 'string' || id.length === 0) return null
  if (typeof name !== 'string' || name.length === 0) return null
  if (typeof scene !== 'number' || !Number.isInteger(scene) || scene < 0) return null
  if (typeof updatedAt !== 'number' || !Number.isFinite(updatedAt)) return null
  if (!isRecord(blocks)) return null
  return { id, name, scene, updated_at: updatedAt, blocks }
}

export function sanitizeSummary(raw: unknown): BlueprintSummary | null {
  const document = sanitizeDocument(raw)
  if (document) return { id: document.id, name: document.name, updated_at: document.updated_at }
  if (!isRecord(raw)) return null
  const { id, name, updated_at: updatedAt } = raw
  if (typeof id !== 'string' || id.length === 0) return null
  if (typeof name !== 'string' || name.length === 0) return null
  if (typeof updatedAt !== 'number' || !Number.isFinite(updatedAt)) return null
  return { id, name, updated_at: updatedAt }
}

function topLevelBlocks(blocks: Record<string, unknown>): unknown[] {
  const inner = blocks.blocks
  // Blockly 序列化：{ blocks: { languageVersion, blocks: [...] } }
  if (isRecord(inner) && Array.isArray(inner.blocks)) return inner.blocks as unknown[]
  // 兼容手写/导入的扁平形状：{ blocks: [...] }
  if (Array.isArray(inner)) return inner as unknown[]
  return []
}

/**
 * 把外部导入的数据规范成 Blockly 工作区状态。
 * 认扁平形状 `{blocks: [...]}` 并包一层；只有其它状态（例如仅 variables）也接受，
 * 认不出来的返回 null，让调用方报错而不是静默存一份打不开的文档。
 */
export function normalizeBlocks(raw: unknown): Record<string, unknown> | null {
  if (!isRecord(raw)) return null
  const inner = raw.blocks
  if (Array.isArray(inner)) {
    return { blocks: { languageVersion: 0, blocks: inner } }
  }
  if (isRecord(inner)) return raw
  const hasOtherState = Object.keys(raw).some((key) => key !== 'blocks')
  return hasOtherState ? { blocks: { languageVersion: 0, blocks: [] }, ...raw } : null
}

/** 深度遍历 Blockly 序列化 JSON 里的每个积木（含 input、shadow 与 next 链）。 */
function walkBlocks(blockList: unknown, visit: (block: Record<string, unknown>) => void): void {
  if (!Array.isArray(blockList)) return
  for (const item of blockList) {
    if (!isRecord(item)) continue
    visit(item)
    if (isRecord(item.inputs)) {
      for (const input of Object.values(item.inputs)) {
        if (!isRecord(input)) continue
        walkBlocks([input.block], visit)
        walkBlocks([input.shadow], visit)
      }
    }
    if (isRecord(item.next)) {
      walkBlocks([item.next.block], visit)
    }
  }
}

/**
 * 结构检查：只做「不连事件就不会跑」和「引用的对象不存在」这类显然的问题。
 * 真正的编译期校验留给引擎侧。
 */
export function inspectDocument(
  document: BlueprintDocument,
  knownActors?: Set<number>,
): BlockingIssue[] {
  const issues: BlockingIssue[] = []
  const top = topLevelBlocks(document.blocks)
  let eventCount = 0

  for (const item of top) {
    if (!isRecord(item)) continue
    const type = typeof item.type === 'string' ? item.type : ''
    if (EVENT_ID_SET.has(type)) {
      eventCount += 1
      continue
    }
    if (type.length === 0) continue
    issues.push({
      level: 'warning',
      message: `「${blockLabel(type)}」不在事件下面，不会执行`,
      blockId: typeof item.id === 'string' ? item.id : undefined,
    })
  }

  if (eventCount === 0) {
    issues.push({ level: 'error', message: '缺少事件积木：蓝图至少需要一个「当…」积木才会运行' })
  }

  if (knownActors) {
    const reported = new Set<string>()
    walkBlocks(top, (block) => {
      const fields = block.fields
      if (!isRecord(fields)) return
      const actor = fields.ACTOR
      if (typeof actor !== 'string' || !/^\d+$/.test(actor)) return
      const id = Number(actor)
      if (knownActors.has(id) || reported.has(actor)) return
      reported.add(actor)
      issues.push({
        level: 'warning',
        message: `引用的对象 #${id} 在当前场景里不存在`,
        blockId: typeof block.id === 'string' ? block.id : undefined,
      })
    })
  }

  return issues
}
