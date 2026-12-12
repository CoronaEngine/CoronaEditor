import { describe, expect, it } from 'vitest'
import { createHistory } from './history'
import type { BlueprintGraph } from './types'

const graph = (label: string): BlueprintGraph => ({
  version: 1,
  nodes: [{ id: label, type: 'on_start', position: { x: 0, y: 0 }, fields: {} }],
  edges: [],
})

describe('graph history', () => {
  it('walks back and forward through pushed snapshots', () => {
    const history = createHistory()
    history.reset(graph('a'))
    history.push(graph('b'))
    history.push(graph('c'))

    expect(history.canUndo).toBe(true)
    expect(history.undo()?.nodes[0].id).toBe('b')
    expect(history.undo()?.nodes[0].id).toBe('a')
    expect(history.canUndo).toBe(false)
    expect(history.undo()).toBeNull()
    expect(history.redo()?.nodes[0].id).toBe('b')
    expect(history.redo()?.nodes[0].id).toBe('c')
    expect(history.canRedo).toBe(false)
  })

  it('drops the forward branch after a new push', () => {
    const history = createHistory()
    history.reset(graph('a'))
    history.push(graph('b'))
    history.undo()
    history.push(graph('d'))

    expect(history.canRedo).toBe(false)
    expect(history.undo()?.nodes[0].id).toBe('a')
  })

  it('ignores a push identical to the current snapshot', () => {
    const history = createHistory()
    history.reset(graph('a'))
    history.push(graph('a'))
    expect(history.size).toBe(1)
  })

  it('keeps at most `limit` snapshots, dropping the oldest', () => {
    const history = createHistory(2)
    history.reset(graph('a'))
    history.push(graph('b'))
    history.push(graph('c'))

    expect(history.size).toBe(2)
    expect(history.undo()?.nodes[0].id).toBe('b')
    expect(history.canUndo).toBe(false)
  })
})
