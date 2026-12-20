import { describe, expect, it } from 'vitest'
import { createDefaultDocument } from './document'
import { createUiHistory } from './history'

function named(name: string) {
  const document = createDefaultDocument()
  document.screens[0].name = name
  return document
}

describe('UI document history', () => {
  it('resets, pushes changed states, and undoes/redoes them', () => {
    const history = createUiHistory()
    const first = createDefaultDocument()
    history.reset(first)
    expect(history.canUndo).toBe(false)
    expect(history.canRedo).toBe(false)

    const second = named('second')
    history.push(second)
    expect(history.size).toBe(2)
    expect(history.canUndo).toBe(true)

    expect(history.undo()?.screens[0].name).toBe('HUD')
    expect(history.canRedo).toBe(true)
    expect(history.redo()?.screens[0].name).toBe('second')
    expect(history.redo()).toBeNull()
  })

  it('ignores a push that equals the current snapshot', () => {
    const history = createUiHistory()
    const document = createDefaultDocument()
    history.reset(document)
    history.push(JSON.parse(JSON.stringify(document)))
    expect(history.size).toBe(1)
  })

  it('drops the redo branch when a new edit is pushed after undo', () => {
    const history = createUiHistory()
    history.reset(named('first'))
    history.push(named('second'))
    expect(history.undo()?.screens[0].name).toBe('first')
    history.push(named('third'))
    expect(history.canRedo).toBe(false)
    expect(history.redo()).toBeNull()
    expect(history.undo()?.screens[0].name).toBe('first')
  })

  it('caps the stack and drops the oldest snapshots', () => {
    const history = createUiHistory(3)
    history.reset(named('0'))
    for (let index = 1; index <= 5; index += 1) history.push(named(String(index)))
    expect(history.size).toBe(3)
    expect(history.undo()?.screens[0].name).toBe('4')
    expect(history.undo()?.screens[0].name).toBe('3')
    expect(history.undo()).toBeNull()
  })
})
