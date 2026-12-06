import { describe, expect, it } from 'vitest'
import {
  createDocument,
  createId,
  inspectDocument,
  nextName,
  normalizeBlocks,
  sanitizeDocument,
} from './documents'
import type { BlueprintDocument, BlueprintSummary } from './types'

function summary(name: string, id = name): BlueprintSummary {
  return { id, name, updated_at: 0 }
}

function documentWith(blocks: unknown[]): BlueprintDocument {
  return {
    id: 'doc',
    name: '蓝图 1',
    scene: 1,
    updated_at: 0,
    blocks: { blocks: { languageVersion: 0, blocks } },
  }
}

describe('createId', () => {
  it('uses the bp-<time>-<random> shape', () => {
    expect(createId()).toMatch(/^bp-[0-9a-z]+-[0-9a-z]{6}$/)
  })

  it('is deterministic when time and randomness are supplied', () => {
    expect(createId(1, () => 0)).toBe('bp-1-000000')
  })
})

describe('nextName', () => {
  it('starts at 蓝图 1 and skips occupied names', () => {
    expect(nextName([])).toBe('蓝图 1')
    expect(nextName([summary('蓝图 1')])).toBe('蓝图 2')
    expect(nextName([summary('蓝图 1'), summary('蓝图 3')])).toBe('蓝图 2')
  })
})

describe('createDocument', () => {
  it('creates an empty document bound to the scene', () => {
    const document = createDocument(7, [summary('蓝图 1')])
    expect(document.scene).toBe(7)
    expect(document.name).toBe('蓝图 2')
    expect(document.blocks).toEqual({ blocks: { languageVersion: 0, blocks: [] } })
  })
})

describe('sanitizeDocument', () => {
  it('accepts a well-formed document', () => {
    const document = documentWith([])
    expect(sanitizeDocument(document)).toEqual(document)
  })

  it('rejects garbage instead of throwing', () => {
    expect(sanitizeDocument(null)).toBeNull()
    expect(sanitizeDocument('text')).toBeNull()
    expect(sanitizeDocument([])).toBeNull()
    expect(sanitizeDocument({ ...documentWith([]), id: '' })).toBeNull()
    expect(sanitizeDocument({ ...documentWith([]), scene: -1 })).toBeNull()
    expect(sanitizeDocument({ ...documentWith([]), updated_at: 'now' })).toBeNull()
  })

  it('requires blocks to be an object, not an array', () => {
    const document = documentWith([])
    expect(sanitizeDocument({ ...document, blocks: [] })).toBeNull()
  })
})

describe('normalizeBlocks', () => {
  it('wraps the flat block array shape', () => {
    expect(normalizeBlocks({ blocks: [{ type: 'bp_on_start' }] })).toEqual({
      blocks: { languageVersion: 0, blocks: [{ type: 'bp_on_start' }] },
    })
  })

  it('leaves the canonical Blockly state untouched', () => {
    const state = { blocks: { languageVersion: 0, blocks: [{ type: 'bp_on_start' }] }, variables: [] }
    expect(normalizeBlocks(state)).toBe(state)
  })

  it('keeps a variables-only state usable and rejects non-objects', () => {
    expect(normalizeBlocks({ variables: [] })).toEqual({
      blocks: { languageVersion: 0, blocks: [] },
      variables: [],
    })
    expect(normalizeBlocks(null)).toBeNull()
    expect(normalizeBlocks('nope')).toBeNull()
    expect(normalizeBlocks({})).toBeNull()
  })
})

describe('inspectDocument', () => {
  it('errors when there is no event block', () => {
    const issues = inspectDocument(documentWith([]))
    expect(issues).toEqual([
      expect.objectContaining({ level: 'error', message: expect.stringContaining('事件') }),
    ])
  })

  it('warns about top-level blocks that are not attached to an event', () => {
    const issues = inspectDocument(
      documentWith([{ type: 'bp_on_start', id: 'a' }, { type: 'bp_log', id: 'b' }]),
    )
    expect(issues).toHaveLength(1)
    expect(issues[0]).toMatchObject({ level: 'warning', blockId: 'b' })
  })

  it('accepts an event with a nested action chain', () => {
    const issues = inspectDocument(
      documentWith([
        {
          type: 'bp_on_start',
          id: 'a',
          next: { block: { type: 'bp_log', id: 'b', inputs: { TEXT: { shadow: { type: 'bp_value_text' } } } } },
        },
      ]),
    )
    expect(issues).toEqual([])
  })

  it('also understands the flat block array shape', () => {
    const flat: BlueprintDocument = {
      ...documentWith([]),
      blocks: { blocks: [{ type: 'bp_on_start', id: 'a' }] },
    }
    expect(inspectDocument(flat)).toEqual([])
  })

  it('warns about actor references that no longer exist', () => {
    const issues = inspectDocument(
      documentWith([
        {
          type: 'bp_on_start',
          id: 'a',
          next: { block: { type: 'bp_destroy_actor', id: 'b', fields: { ACTOR: '9' } } },
        },
      ]),
      new Set([1, 2]),
    )
    expect(issues).toEqual([
      expect.objectContaining({ level: 'warning', blockId: 'b', message: expect.stringContaining('#9') }),
    ])
  })

  it('stays quiet when the referenced actor exists', () => {
    const issues = inspectDocument(
      documentWith([
        {
          type: 'bp_on_start',
          id: 'a',
          next: { block: { type: 'bp_destroy_actor', id: 'b', fields: { ACTOR: '2' } } },
        },
      ]),
      new Set([2]),
    )
    expect(issues).toEqual([])
  })
})
