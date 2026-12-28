type Item = Record<string, unknown>
const isMap = (v: unknown): v is Item => !!v && typeof v === 'object' && !Array.isArray(v)
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

export interface Difference {
  path: string[]
  before: unknown
  after: unknown
}

// UI screens/widgets are ordered by layer. A concurrent structural change
// cannot be merged by numeric array index.
export function reconcile<T>(base: T, local: T, remote: T) {
  const conflicts: Difference[] = []
  function visit(b: unknown, l: unknown, r: unknown, path: string[]): unknown {
    if (same(b, l)) return r
    if (same(b, r) || same(l, r)) return l
    if (isMap(b) && isMap(l) && isMap(r)) {
      const keys = new Set([...Object.keys(l), ...Object.keys(r)])
      return Object.fromEntries([...keys].map(k => [k, visit(b[k], l[k], r[k], [...path, k])]))
    }
    if (Array.isArray(b) && Array.isArray(l) && Array.isArray(r) &&
        [...b, ...l, ...r].every(v => typeof v?.id === 'string')) {
      const ids = (items: Item[]) => items.map(v => v.id)
      const order = visit(ids(b), ids(l), ids(r), [...path, '$order']) as string[]
      const [bm, lm, rm] = [b, l, r].map(items => new Map(items.map(v => [v.id, v])))
      const result = new Map()
      for (const id of new Set([...bm.keys(), ...lm.keys(), ...rm.keys()])) {
        const value = visit(bm.get(id), lm.get(id), rm.get(id), [...path, id])
        if (value !== undefined) result.set(id, value)
      }
      return [...new Set([...order, ...result.keys()])].filter(id => result.has(id)).map(id => result.get(id))
    }
    conflicts.push({ path, before: r, after: l })
    return l
  }
  const merged = visit(base, local, remote, []) as T
  return { merged, conflicts }
}

export function differences(before: unknown, after: unknown, path: string[] = []): Difference[] {
  if (same(before, after)) return []
  if (isMap(before) && isMap(after)) {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)])
    return [...keys].flatMap(k => differences(before[k], after[k], [...path, k]))
  }
  if (Array.isArray(before) && Array.isArray(after) &&
      [...before, ...after].every(v => typeof v?.id === 'string')) {
    const keyed = (items: Item[]) => Object.fromEntries(items.map(v => [String(v.id), v]))
    return [
      ...differences(before.map(v => v.id), after.map(v => v.id), [...path, '$order']),
      ...differences(keyed(before), keyed(after), path),
    ]
  }
  return [{ path, before, after }]
}
