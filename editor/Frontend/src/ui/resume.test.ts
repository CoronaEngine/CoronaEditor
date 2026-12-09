import { describe, expect, it } from 'vitest'
import { resumeTarget } from './resume'

describe('resumeTarget', () => {
  it('reads name and scene from a project payload', () => {
    expect(resumeTarget({ name: 'MyProject', scene: 11 })).toEqual({ name: 'MyProject', scene: 11 })
  })

  it('falls back to a generic name', () => {
    expect(resumeTarget({ scene: 3 })).toEqual({ name: '当前项目', scene: 3 })
  })

  it('returns null when nothing is open', () => {
    expect(resumeTarget(null)).toBeNull()
    expect(resumeTarget({})).toBeNull()
    expect(resumeTarget('nope')).toBeNull()
  })

  it('rejects a payload without an integer scene', () => {
    expect(resumeTarget({ name: 'x' })).toBeNull()
    expect(resumeTarget({ name: 'x', scene: 1.5 })).toBeNull()
    expect(resumeTarget({ name: 'x', scene: '1' })).toBeNull()
  })
})
