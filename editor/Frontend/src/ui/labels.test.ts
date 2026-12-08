import { describe, expect, it } from 'vitest'
import { assetStateLabel } from './labels'

describe('assetStateLabel', () => {
  it('maps the four engine states to Chinese', () => {
    expect(assetStateLabel('queued')).toBe('排队中')
    expect(assetStateLabel('loading')).toBe('加载中')
    expect(assetStateLabel('ready')).toBe('已就绪')
    expect(assetStateLabel('failed')).toBe('加载失败')
  })

  it('falls back to the raw value', () => {
    expect(assetStateLabel('weird')).toBe('weird')
  })
})
