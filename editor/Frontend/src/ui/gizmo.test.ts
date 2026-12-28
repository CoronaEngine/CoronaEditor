import { expect, it } from 'vitest'
import { boundsCenter, frameFor, handles, dragValue, keepCenter, uniformScale, worldCenter, type FrameInput } from './gizmo'
import { transformWriter } from './transformWriter'
import type { Transform } from '../corona'

const view: FrameInput = { position: [0, 0, -5], forward: [0, 0, 1], up: [0, 1, 0], fov: 90 }
const transform: Transform = { position: [0, 0, 0], rotation: { yaw: 0, pitch: 0, roll: 0 }, scale: [1, 1, 1] }

it('keeps an offset mesh fixed at its center while rotating and scaling, including undo', async () => {
  const local = boundsCenter({ min: [1, -1, -1], max: [3, 1, 1] })!
  const next = keepCenter(transform, { rotation: { roll: Math.PI / 2 }, scale: [-2, 1, 1] }, local)
  expect(next.position![1]).toBeCloseTo(4)
  expect(worldCenter(next, local)[0]).toBeCloseTo(2)
  expect(worldCenter(next, local)[1]).toBeCloseTo(0)
  let current = transform
  const writer = transformWriter([], transform, 'mesh', async () => ({ guid: 'mesh', transform: current }),
    async value => { current = value }, () => true)
  await writer.write(next)
  expect(current).toEqual(next)
  await writer.write(transform)
  expect(current).toEqual(transform)
  current = { ...next, position: [42, 0, 0] }
  await expect(writer.write(next)).rejects.toThrow('修改')
})

it('projects against the full window and clips points outside the depth range', () => {
  const frame = frameFor(view, 1000, 600)!
  expect(frame.project([1, 1, 0])).toMatchObject({ x: 560, y: 240 })
  expect(frame.project([0, 0, -6])).toBeNull()
  expect(frameFor({ ...view, mirrored: true }, 1000, 600)!.project([1, 0, 0])?.x).toBe(440)
  expect(frameFor({ ...view, up: [0, 0, 1] }, 1000, 600)).toBeNull()
})

it('uses world axes for translation and local axes for scale', () => {
  const frame = frameFor(view, 1000, 600)!
  const origin = { x: 500, y: 300 }
  const pose = { ...transform, rotation: { roll: Math.PI / 2 } }
  const move = handles(frame, pose, 'move')[0]
  expect(dragValue(move, origin, { x: 560, y: 300 }, 0, false)).toBeCloseTo(1)
  const scale = handles(frame, pose, 'scale')[0]
  expect(dragValue(scale, origin, { x: 500, y: 220 }, 1, false)).toBeGreaterThan(1)
  expect(dragValue(scale, origin, { x: 500, y: 500 }, 1, false)).toBeGreaterThan(0)
})

it('snaps a rotation in radians and scales all components without losing the aspect ratio', () => {
  const frame = frameFor(view, 1000, 600)!
  const ring = handles(frame, transform, 'rotate')[2]
  expect(dragValue(ring, ring.ring[0], ring.ring[23], 0, true)).toBeCloseTo(Math.PI / 2)
  expect(uniformScale({ x: 0, y: 0 }, { x: 59, y: 0 }, [-2, 3, 1], true)).toEqual([-3, 4.5, 1.5])
})

it('preserves other channels during a live drag and restores the original on cancel', async () => {
  let current = structuredClone(transform)
  const writer = transformWriter(['position', 0], 0, 'id', async () => ({ guid: 'id', transform: current }),
    async next => { current = next }, () => true)
  await writer.write(2)
  current.position![1] = 4
  await writer.write(3)
  expect(current.position).toEqual([3, 4, 0])
  await writer.write(0)
  expect(current.position).toEqual([0, 4, 0])
  await writer.write(1)
  current.position![0] = 9
  await expect(writer.write(1, true)).rejects.toThrow('修改')
  current.position![0] = 11
  await expect(writer.write(2)).rejects.toThrow('修改')
  expect(current.position![0]).toBe(11)
})

it('limits a single depth drag near the vanishing point without reversing direction', () => {
  const frame = frameFor(view, 1000, 600)!
  const axis = handles(frame, { position: [1, 0, 0] }, 'move')[2]
  const start = { x: 540, y: 300 }
  expect(dragValue(axis, start, { x: 520, y: 300 }, 0, false)).toBeCloseTo(2.5)
  expect(dragValue(axis, start, { x: 480, y: 300 }, 0, false)).toBeCloseTo(5)
  expect(dragValue(axis, start, { x: 400, y: 300 }, 0, false)).toBeCloseTo(5)
})
