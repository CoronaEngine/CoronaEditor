import type { UiDocument } from './types'

export interface UiHistory {
  reset(document: UiDocument): void
  push(document: UiDocument): void
  undo(): UiDocument | null
  redo(): UiDocument | null
  readonly canUndo: boolean
  readonly canRedo: boolean
  readonly size: number
}

export function createUiHistory(limit = 50): UiHistory {
  const capped = Math.max(1, limit)
  let entries: string[] = []
  let cursor = -1

  const snapshot = (document: UiDocument): string => JSON.stringify(document)
  const current = (): UiDocument | null =>
    cursor >= 0 ? (JSON.parse(entries[cursor]) as UiDocument) : null

  return {
    reset(document) {
      entries = [snapshot(document)]
      cursor = 0
    },
    push(document) {
      const text = snapshot(document)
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
