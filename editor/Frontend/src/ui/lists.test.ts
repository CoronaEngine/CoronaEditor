import { describe, expect, it } from 'vitest'
import { pruneSelection } from './lists'

describe('pruneSelection', () => {
  const actors = [{ id: 1 }, { id: 3 }]

  it('keeps an id that is still present', () => {
    expect(pruneSelection(actors, 3)).toBe(3)
  })

  it('drops an id the list no longer contains', () => {
    expect(pruneSelection(actors, 2)).toBeNull()
  })

  it('keeps null as null', () => {
    expect(pruneSelection(actors, null)).toBeNull()
    expect(pruneSelection([], 1)).toBeNull()
  })
})
