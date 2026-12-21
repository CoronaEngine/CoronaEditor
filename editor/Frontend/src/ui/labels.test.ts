import { describe, expect, it } from 'vitest'
import { assetStateLabel, viewModeLabel } from './labels'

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

describe('viewModeLabel', () => {
  it('maps scene, blueprint, and UI modes to Chinese', () => {
    expect(viewModeLabel('scene')).toBe('场景')
    expect(viewModeLabel('blueprint')).toBe('蓝图')
    expect(viewModeLabel('ui')).toBe('界面')
  })
})
