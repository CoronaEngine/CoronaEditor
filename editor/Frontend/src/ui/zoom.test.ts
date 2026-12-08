import { describe, expect, it } from 'vitest'
import { keepCenterOffset } from './zoom'

describe('keepCenterOffset', () => {
  it('shifts nothing when the anchored point did not move', () => {
    expect(keepCenterOffset({ x: 10, y: 20 }, { x: 10, y: 20 }, 1)).toEqual({ x: 0, y: 0 })
  })

  it('compensates by the flow-space delta times the zoom', () => {
    // 画布变矮后，屏幕中心对应的流坐标变小（100 → 60），
    // 视图要往负方向平移，才能让原来的流坐标重新落在中心。
    expect(keepCenterOffset({ x: 100, y: 200 }, { x: 60, y: 170 }, 2)).toEqual({ x: -80, y: -60 })
  })

  it('keeps fractional zoom exact', () => {
    expect(keepCenterOffset({ x: 0, y: 0 }, { x: 50, y: -25 }, 0.5)).toEqual({ x: 25, y: -12.5 })
  })
})
