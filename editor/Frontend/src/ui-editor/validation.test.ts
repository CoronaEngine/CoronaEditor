import { describe, expect, it } from 'vitest'
import { isValidImageSrc } from './validation'

describe('image source validation', () => {
  it.each([
    '',
    'assets/ui/icon.png',
    'ui/bg.jpg',
    'assets/UI/Icon.PNG',
    'assets/ui/button-hover.webp',
  ])('accepts %j', (value) => {
    expect(isValidImageSrc(value)).toBe(true)
  })

  it.each([
    'icon.png',
    '/assets/ui/icon.png',
    'assets/../icon.png',
    'assets//icon.png',
    'assets/icon.exe',
    'https://example.com/icon.png',
    'assets\\icon.png',
    'ui/icon.png/',
    'assets/icon.png\n',
  ])('rejects %j', (value) => {
    expect(isValidImageSrc(value)).toBe(false)
  })
})
