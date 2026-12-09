import { describe, expect, it } from 'vitest'
import { actorDescWithBody, DEFAULT_MECHANICS } from './sceneDesc'

describe('DEFAULT_MECHANICS', () => {
  it('matches the SDK opt-in body defaults', () => {
    expect(DEFAULT_MECHANICS.body).toBe('dynamic')
    expect(DEFAULT_MECHANICS.mass).toBe(1)
    expect(DEFAULT_MECHANICS.restitution).toBe(0.8)
    expect(DEFAULT_MECHANICS.damping).toBe(0.99)
    expect(DEFAULT_MECHANICS.lock_linear).toHaveLength(3)
    expect(DEFAULT_MECHANICS.lock_angular).toHaveLength(3)
  })
})

describe('actorDescWithBody', () => {
  it('adds a default body when the desc has none', () => {
    const desc = actorDescWithBody({ name: 'box' })
    expect(desc.mechanics).toEqual(DEFAULT_MECHANICS)
  })

  it('keeps an explicit body untouched', () => {
    const custom = { ...DEFAULT_MECHANICS, body: 'static' as const, mass: 5 }
    expect(actorDescWithBody({ name: 'box', mechanics: custom }).mechanics).toBe(custom)
  })

  it('preserves the other desc fields', () => {
    const desc = actorDescWithBody({ name: 'box', geometry: { model_id: 7 }, visible: false })
    expect(desc.name).toBe('box')
    expect(desc.geometry).toEqual({ model_id: 7 })
    expect(desc.visible).toBe(false)
  })

  it('never shares the lock arrays between descs', () => {
    const first = actorDescWithBody({ name: 'a' }).mechanics!
    const second = actorDescWithBody({ name: 'b' }).mechanics!
    expect(first.lock_linear).not.toBe(second.lock_linear)
    expect(first.lock_angular).not.toBe(second.lock_angular)
  })
})
