import type { Transform, Vec3Json } from '../corona'
import { fieldAt, replaceAt, type FieldPath } from '../core/sceneHistory'
import { sameValue } from '../core/panelHistory'

// The native setter writes the entire TRS. Rebase each sample onto the latest siblings.
export type DragValue = number | Vec3Json | Transform
export function transformWriter(path: FieldPath, initial: DragValue, guid: string,
  read: () => Promise<{ guid: string; transform: Transform }>,
  set: (value: Transform) => Promise<void>, valid: () => boolean) {
  let last = initial
  return {
    get last() { return last },
    async write(next: DragValue, verify = false) {
      const unchanged = sameValue(next, last)
      if (unchanged && !verify) return
      const values = typeof next === 'number' ? [next] : Array.isArray(next) ? next :
        [...next.position ?? [], ...next.scale ?? [], ...Object.values(next.rotation ?? {})]
      if (values.some(v => !Number.isFinite(Math.fround(v)))) {
        throw Error('变换数值超出范围')
      }
      const current = await read()
      if (!valid() || !guid || current.guid !== guid || !sameValue(last, fieldAt(current.transform, path))) {
        throw Object.assign(Error('物体或属性已被修改，已停止拖动并保留最新值'), { code: 'CONFLICT' })
      }
      if (unchanged) return
      await set(replaceAt(current.transform, path, next) as Transform)
      last = next
    },
  }
}
