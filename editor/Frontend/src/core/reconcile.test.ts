import { expect, it } from 'vitest'
import { differences, reconcile } from './reconcile'

const base = [{ id: 'btn', rect: { x: 0, y: 10 }, text: 'Play' }]
const local = [{ ...base[0], rect: { x: 5, y: 10 } }]

it('merges independent widget changes by stable id even after reordering', () => {
  const remote = [{ ...base[0], id: 'new' }, { ...base[0], text: 'Start' }]
  expect(reconcile(base, local, remote)).toEqual({
    merged: [remote[0], { ...local[0], text: 'Start' }], conflicts: [],
  })
  expect(differences(base, local)).toEqual([{ path: ['btn', 'rect', 'x'], before: 0, after: 5 }])
})

it('identifies same-field edits and deletion against an edited widget', () => {
  const other = [{ ...base[0], rect: { x: 6, y: 10 } }]
  expect(reconcile(base, local, other).conflicts[0].path).toEqual(['btn', 'rect', 'x'])
  expect(reconcile(base, local, []).conflicts[0].path).toEqual(['btn'])
  expect(reconcile(base, [], local).conflicts[0].path).toEqual(['btn'])
  expect(reconcile(base, local, local).conflicts).toEqual([])
})
