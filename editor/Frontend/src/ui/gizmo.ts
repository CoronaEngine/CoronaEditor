import type { ActorInfo, Transform, Vec3Json as Vec3 } from '../corona'

export type Tool = 'move' | 'rotate' | 'scale'
export type Point = { x: number; y: number }
export interface FrameInput {
  position: Vec3
  forward: Vec3
  up: Vec3
  fov: number
  mirrored?: boolean
  near?: number
  far?: number
}

const axes: Vec3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
const angles = ['pitch', 'yaw', 'roll'] as const
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0],
]
function unit(v: Vec3): Vec3 | null {
  const n = Math.hypot(...v)
  return n > 1e-7 ? [v[0] / n, v[1] / n, v[2] / n] : null
}

export function rotateVec(value: Vec3, rotation: { pitch?: number; yaw?: number; roll?: number }): Vec3 {
  const pitch = rotation.pitch ?? 0
  const yaw = rotation.yaw ?? 0
  const roll = rotation.roll ?? 0
  const cx = Math.cos(pitch)
  const sx = Math.sin(pitch)
  const cy = Math.cos(yaw)
  const sy = Math.sin(yaw)
  const cz = Math.cos(roll)
  const sz = Math.sin(roll)
  // 先绕 X（pitch），再绕 Y（yaw），最后绕 Z（roll）。
  const y1 = value[1] * cx - value[2] * sx
  const z1 = value[1] * sx + value[2] * cx
  const x2 = value[0] * cy + z1 * sy
  const z2 = -value[0] * sy + z1 * cy
  return [x2 * cz - y1 * sz, x2 * sz + y1 * cz, z2]
}

// The native camera fills the window. Dock panels clip the overlay, not the projection.
export function frameFor(view: FrameInput, width: number, height: number) {
  const forward = unit(view.forward)
  const right = forward && unit(cross(view.up, forward))
  if (!forward || !right || !(view.fov > 0 && view.fov < 180 && width > 0 && height > 0)) return null
  const up = cross(forward, right)
  const focal = height / (2 * Math.tan(view.fov * Math.PI / 360))
  const sign = view.mirrored ? -1 : 1
  function project(position: Vec3) {
    const d = position.map((v, i) => v - view.position[i]) as Vec3
    const depth = dot(d, forward!)
    if (!(depth > Math.max(0.0001, view.near ?? 0) && depth < (view.far ?? Infinity))) return null
    return { x: width / 2 + sign * focal * dot(d, right!) / depth,
      y: height / 2 - focal * dot(d, up) / depth, depth }
  }
  return { project, forward, right, up, sign, focal, width, height }
}

type Frame = NonNullable<ReturnType<typeof frameFor>>
export interface Handle {
  tool: Tool
  axis: number
  path: [string, string | number]
  center: Point
  tip: Point
  vector: Point
  depthRate: number
  ring: Point[]
}
const length = (p: Point) => Math.hypot(p.x, p.y)
const offset = (p: Point, v: Point, k: number): Point => ({ x: p.x + v.x * k, y: p.y + v.y * k })
export function boundsCenter(bounds: ActorInfo['bounds']): Vec3 | undefined {
  if (!bounds || !bounds.min.every((v, i) => Number.isFinite(v) &&
    Number.isFinite(bounds.max[i]) && v <= bounds.max[i])) return
  return bounds.min.map((v, i) => (v + bounds.max[i]) / 2) as Vec3
}

function centerOffset(pose: Transform, local: Vec3): Vec3 {
  const scaled = local.map((v, i) => v * (pose.scale?.[i] ?? 1)) as Vec3
  return rotateVec(scaled, pose.rotation ?? {})
}

export function worldCenter(pose: Transform, local?: Vec3): Vec3 {
  const p = pose.position ?? [0, 0, 0]
  if (!local) return p
  const offset = centerOffset(pose, local)
  return [p[0] + offset[0], p[1] + offset[1], p[2] + offset[2]]
}

// Compute from the drag start each time so repeated samples don't accumulate drift.
export function keepCenter(start: Transform, changed: Transform, local: Vec3): Transform {
  const before = centerOffset(start, local)
  const after = centerOffset(changed, local)
  const position = before.map((v, i) => (start.position?.[i] ?? 0) + (v - after[i])) as Vec3
  return { ...changed, position }
}

export function handles(frame: Frame, pose: Transform, tool: Tool, local?: Vec3): Handle[] {
  if (!pose.position) return []
  const center = frame.project(worldCenter(pose, local))
  if (!center) return []
  const { rotation = {} } = pose
  // Derivative of the perspective divide, in CSS pixels per world unit.
  const projectAxis = (v: Vec3) => {
    const z = dot(v, frame.forward)
    return {
      x: (frame.sign * frame.focal * dot(v, frame.right) - (center.x - frame.width / 2) * z) / center.depth,
      y: (-frame.focal * dot(v, frame.up) - (center.y - frame.height / 2) * z) / center.depth,
    }
  }
  return axes.map((basis, axis): Handle => {
    // Rz Ry Rx: pitch is about the rotated X, yaw about Rz Y, roll about Z.
    const orientation = tool === 'scale' ? rotation : tool === 'move' || axis === 2 ? {} :
      { roll: rotation.roll, yaw: axis === 0 ? rotation.yaw : 0 }
    const direction = rotateVec(basis, orientation)
    const vector = projectAxis(direction)
    const depthRate = dot(direction, frame.forward) / center.depth
    const tip = offset(center, vector, Math.min(86 / Math.max(length(vector), 1e-8), 124 * center.depth / frame.focal))
    const ring: Point[] = []
    if (tool === 'rotate') {
      const u = projectAxis(rotateVec(axes[(axis + 1) % 3], orientation))
      const v = projectAxis(rotateVec(axes[(axis + 2) % 3], orientation))
      const radius = 78 / Math.max(length(u), length(v), 1e-8)
      for (let i = 0; i < 96; i++) {
        const a = i * Math.PI / 48
        ring.push(offset(offset(center, u, radius * Math.cos(a)), v, radius * Math.sin(a)))
      }
    }
    return { tool, axis, vector, depthRate, center, tip, ring,
      path: tool === 'rotate' ? ['rotation', angles[axis]] : [tool === 'move' ? 'position' : 'scale', axis] }
  })
}

export function uniformScale(start: Point, end: Point, initial: Vec3, snap: boolean) {
  const delta = (end.x - start.x - end.y + start.y) / 120
  const factor = Math.max(0.001, 1 + (snap ? Math.round(delta * 10) / 10 : delta))
  return initial.map(v => v * factor) as Vec3
}

export function dragValue(handle: Handle, start: Point, end: Point, initial: number, snap: boolean) {
  const { vector, depthRate, ring, tool, center } = handle
  const dx = end.x - start.x, dy = end.y - start.y
  let delta: number
  if (tool === 'rotate') {
    const a = ring[0], b = ring[24]
    const u = { x: a.x - center.x, y: a.y - center.y }
    const v = { x: b.x - center.x, y: b.y - center.y }
    const det = u.x * v.y - u.y * v.x
    if (Math.abs(det) > 600) {
      const angle = (p: Point) => Math.atan2(u.x * (p.y - center.y) - u.y * (p.x - center.x),
        v.y * (p.x - center.x) - v.x * (p.y - center.y))
      delta = angle(end) - angle(start)
      delta = Math.atan2(Math.sin(delta), Math.cos(delta))
    } else {
      // An edge-on ring projects to a line. Use the tangent at the grabbed segment.
      const dist = (p: Point) => Math.hypot(start.x - p.x, start.y - p.y)
      const i = ring.indexOf(ring.reduce((p, q) => dist(p) < dist(q) ? p : q))
      const p = ring[i], q = ring[(i + 1) % ring.length]
      delta = (dx * (q.x - p.x) + dy * (q.y - p.y)) / (78 * Math.max(0.001, Math.hypot(q.x - p.x, q.y - p.y)))
    }
  } else {
    const n = Math.max(length(vector), 1e-8)
    const pixels = (dx * vector.x + dy * vector.y) / n
    if (tool === 'move') {
      // Halfway to the vanishing point already doubles camera-space depth.
      // Beyond it, stop this gesture instead of amplifying a few pixels into a huge jump.
      const fraction = pixels * depthRate / n
      delta = fraction >= 0.5 ? 1 / depthRate : pixels / (n - pixels * depthRate)
    } else {
      delta = pixels / 86 * Math.max(1, Math.abs(initial))
    }
  }
  const step = tool === 'rotate' ? Math.PI / 12 : 0.1
  const value = initial + (snap ? Math.round(delta / step) * step : delta)
  return tool !== 'scale' ? value : initial < 0 ? Math.min(-0.001, value) : Math.max(0.001, value)
}
