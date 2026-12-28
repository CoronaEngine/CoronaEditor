import { corona, type CameraInfo, type MaterialState, type SceneEnvironment } from '../corona'
import type { EditLease } from './actorLease'
import { recordEdit, type Edit } from './operations'

// Native scene properties may round a JS input to a 32-bit floating point value.
export function sameValue(left: unknown, right: unknown): boolean {
  if (left === right) return true
  if (typeof left === 'number' && typeof right === 'number') {
    return Math.fround(left) === Math.fround(right) && Number.isFinite(Math.fround(left))
  }
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false
  const a = left as Record<string, unknown>, b = right as Record<string, unknown>
  return Array.isArray(a) === Array.isArray(b) && Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every(key => Object.hasOwn(b, key) && sameValue(a[key], b[key]))
}

function conflict(): never {
  throw new Error('目标已被删除或修改，已保留当前值')
}

// Only reverse fields touched by the original edit. Other components may have
// changed since the edit, including other channels of the same material.
function restore(current: unknown, expected: unknown, desired: unknown): unknown {
  if (sameValue(expected, desired)) return current
  if (sameValue(current, expected)) return desired
  if (Array.isArray(current) && Array.isArray(expected) && Array.isArray(desired) &&
      current.length === expected.length && current.length === desired.length) {
    return current.map((item, i) => restore(item, expected[i], desired[i]))
  }
  if (current && expected && desired && typeof current === 'object' &&
      typeof expected === 'object' && typeof desired === 'object' &&
      ![current, expected, desired].some(Array.isArray)) {
    const result: Record<string, unknown> = { ...current }
    for (const [key, value] of Object.entries(desired)) {
      result[key] = restore(result[key], (expected as Record<string, unknown>)[key], value)
    }
    return result
  }
  return conflict()
}

export function mergeMaterials(list: MaterialState[], expected: MaterialState[], desired: MaterialState[]) {
  if (list.length !== expected.length ||
      list.some((m, i) => m.name !== expected[i].name || m.index !== expected[i].index)) return conflict()
  return restore(list, expected, desired) as MaterialState[]
}

export const panelLabels: Record<string, string> = {
  'environment.update': '环境光照', 'material.update': '材质',
  'camera.pose': '相机参数', 'camera.view': '相机视图',
  'camera.vision': '相机渲染设置', 'camera.activate': '切换相机',
}

type CameraField = 'pose' | 'view' | 'vision'
async function writeCamera(scene: number, id: number, key: CameraField, value: unknown, lease: EditLease) {
  if (key === 'pose') await corona.setCameraPose(scene, id, value as CameraInfo['pose'], lease)
  else if (key === 'view') await corona.setCameraView(scene, id, value as CameraInfo['view'], lease)
  else await corona.setCameraVision(scene, id, value as NonNullable<CameraInfo['vision']>, lease)
}

export async function replayPanel(edits: Edit[], redo: boolean, actorId: number | undefined,
    guid: string | undefined, valid: () => boolean) {
  const journal = recordEdit
  const changes = edits.map(edit => redo ? edit : { ...edit, before: edit.after, after: edit.before })
  const { target, action, before, after } = changes[0]
  const scene = Number(target.documentId)
  const id = Number(target.objectId)
  const scope: Edit['target'] = action === 'environment.update' ? { documentId: scene, kind: 'environment' }
    : action === 'material.update' ? { documentId: scene, objectId: actorId ?? id, property: 'materials' }
    : { documentId: scene, kind: 'camera', objectId: action === 'camera.activate' ? undefined : id }
  await journal.withResource(scope, async lease => {
    if (action === 'environment.update') {
      const state = await corona.sceneEnvironment(scene)
      if (state.authored_lighting) return conflict()
      const patch: Partial<SceneEnvironment> = {}
      for (const edit of changes) {
        const key = edit.target.property as keyof SceneEnvironment
        if (!sameValue(state[key], edit.before)) return conflict()
        Object.assign(patch, { [key]: edit.after })
      }
      if (!valid()) return
      await corona.setSceneEnvironment(scene, patch, lease)
    } else if (action === 'material.update') {
      if (actorId === undefined || !guid) return conflict()
      const info = await corona.actorInfo(scene, actorId)
      const list = info.materials ?? []
      if (info.guid !== guid) return conflict()
      const materials = mergeMaterials(list, before as MaterialState[], after as MaterialState[])
      if (!valid()) return
      await corona.setMaterials(scene, actorId, materials, lease)
      changes[0] = { ...changes[0], target: { ...target, objectId: actorId }, before: list, after: materials }
    } else {
      const cameras = await corona.listCameras(scene)
      if (!valid()) return
      if (action === 'camera.activate') {
        if (cameras.find(c => c.active)?.id !== before || !cameras.some(c => c.id === after)) return conflict()
        await corona.setActiveCamera(scene, Number(after), lease)
      } else {
        const camera = cameras.find(c => c.id === id)
        if (!camera) return conflict()
        const writes = changes.map(edit => {
          const key = edit.action.slice('camera.'.length) as CameraField
          const current = camera[key]
          if (!current || !edit.before || !edit.after) return conflict()
          return { key, current, next: restore(current, edit.before, edit.after) }
        })
        let applied = 0
        try {
          for (const write of writes) {
            if (!valid()) throw Error('场景已切换')
            await writeCamera(scene, id, write.key, write.next, lease)
            applied++
          }
        } catch (error) {
          if (valid()) {
            for (const write of writes.slice(0, applied).reverse()) {
              await writeCamera(scene, id, write.key, write.current, lease)
            }
          }
          throw error
        }
      }
    }
    journal.group(changes.map(edit => ({ ...edit, action: edit.action + (redo ? '.redo' : '.undo') })), lease)
  })
}
