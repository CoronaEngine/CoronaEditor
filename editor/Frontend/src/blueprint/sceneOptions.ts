import { ref } from 'vue'
import type { NodeFieldOption } from './types'

/** 当前场景的可选项；蓝图面板在场景/对象变化时更新，节点组件直接读这些 ref。 */
const actors = ref<{ guid: string; name: string }[]>([])
const cameras = ref<{ index: number }[]>([])

export function setSceneActors(list: { guid: string; name: string }[]): void {
  actors.value = list
}

export function setSceneCameras(list: { index: number }[]): void {
  cameras.value = list
}

/**
 * 对象引用存 GUID，不存桥接的运行时 id：id 每次进程重排，蓝图一存盘就会指错对象。
 */
export function actorSelectOptions(current?: string | number): NodeFieldOption[] {
  const options = actors.value.map((actor) => ({
    value: actor.guid,
    label: `${actor.name} · ${actor.guid.slice(0, 8)}`,
  }))
  if (options.length === 0) options.push({ value: '0', label: '（先创建对象）' })
  const value = current === undefined ? '0' : String(current)
  if (!options.some((option) => option.value === value)) {
    options.push({ value, label: `${value}（不存在）` })
  }
  return options
}

/** 相机没有 GUID/名字，按场景里的列表下标引用。 */
export function cameraSelectOptions(current?: string | number): NodeFieldOption[] {
  const options = cameras.value.map((camera) => ({
    value: String(camera.index),
    label: `相机 ${camera.index}`,
  }))
  if (options.length === 0) options.push({ value: '0', label: '（场景里没有相机）' })
  const value = current === undefined ? '0' : String(current)
  if (!options.some((option) => option.value === value)) {
    options.push({ value, label: `相机 ${value}（不存在）` })
  }
  return options
}
