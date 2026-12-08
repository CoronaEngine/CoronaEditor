/** 视图/画布相关的纯计算，方便单测。 */

export interface FlowPoint {
  x: number
  y: number
}

/**
 * 画布尺寸变化后，要让「变化前中心处的流坐标」重新回到视图中心，
 * 需要给 viewport 的平移补多少屏幕像素。
 * 流坐标（世界）差乘以缩放即屏幕差。
 */
export function keepCenterOffset(
  previous: FlowPoint,
  next: FlowPoint,
  zoom: number,
): { x: number; y: number } {
  return { x: (next.x - previous.x) * zoom, y: (next.y - previous.y) * zoom }
}
