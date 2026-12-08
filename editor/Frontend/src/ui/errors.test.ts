import { describe, expect, it } from 'vitest'
import { describeError, errorText } from './errors'

describe('describeError', () => {
  it('reads message from Error and from {message}', () => {
    expect(describeError(new Error('x'))).toBe('x')
    expect(describeError({ message: 'y' })).toBe('y')
    expect(describeError(42)).toBe('42')
  })
})

describe('errorText', () => {
  it('prefixes the business code when present', () => {
    expect(errorText({ code: 'E_BAD', message: '坏了' })).toBe('E_BAD：坏了')
    expect(errorText(new Error('坏了'))).toBe('坏了')
  })
})
