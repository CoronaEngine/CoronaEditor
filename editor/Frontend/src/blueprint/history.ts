/** 画布编辑历史：整图快照栈，撤销/重做回到上一个快照。 */

import type { BlueprintGraph } from './types'

export interface GraphHistory {
  push(graph: BlueprintGraph): void
  undo(): BlueprintGraph | null
  redo(): BlueprintGraph | null
  reset(graph: BlueprintGraph): void
  readonly canUndo: boolean
  readonly canRedo: boolean
  readonly size: number
}

export function createHistory(limit = 50): GraphHistory {
  const capped = Math.max(1, limit)
  let entries: string[] = []
  let cursor = -1

  const snapshot = (graph: BlueprintGraph): string => JSON.stringify(graph)
  const current = (): BlueprintGraph | null =>
    cursor >= 0 ? (JSON.parse(entries[cursor]) as BlueprintGraph) : null

  return {
    push(graph) {
      const text = snapshot(graph)
      if (cursor >= 0 && entries[cursor] === text) return
      entries = entries.slice(0, cursor + 1)
      entries.push(text)
      if (entries.length > capped) entries = entries.slice(entries.length - capped)
      cursor = entries.length - 1
    },
    undo() {
      if (cursor <= 0) return null
      cursor -= 1
      return current()
    },
    redo() {
      if (cursor < 0 || cursor >= entries.length - 1) return null
      cursor += 1
      return current()
    },
    reset(graph) {
      entries = [snapshot(graph)]
      cursor = 0
    },
    get canUndo() {
      return cursor > 0
    },
    get canRedo() {
      return cursor >= 0 && cursor < entries.length - 1
    },
    get size() {
      return entries.length
    },
  }
}
