import { ref } from 'vue'
import type { NodeFieldOption } from './types'

/** 当前场景的可选项；蓝图面板在场景/对象变化时更新，节点组件直接读这些 ref。 */
const actors = ref<{ id: number; name: string }[]>([])
const cameras = ref<{ id: number }[]>([])

export function setSceneActors(list: { id: number; name: string }[]): void {
  actors.value = list
}

export function setSceneCameras(list: { id: number }[]): void {
  cameras.value = list
}

export function actorSelectOptions(current?: string | number): NodeFieldOption[] {
  const options = actors.value.map((actor) => ({
    value: String(actor.id),
    label: `${actor.name} #${actor.id}`,
  }))
  if (options.length === 0) options.push({ value: '0', label: '（先创建对象）' })
  const value = current === undefined ? '0' : String(current)
  if (!options.some((option) => option.value === value)) {
    options.push({ value, label: `#${value}（不存在）` })
  }
  return options
}

export function cameraSelectOptions(current?: string | number): NodeFieldOption[] {
  const options = cameras.value.map((camera) => ({
    value: String(camera.id),
    label: `相机 #${camera.id}`,
  }))
  if (options.length === 0) options.push({ value: '0', label: '（场景里没有相机）' })
  const value = current === undefined ? '0' : String(current)
  if (!options.some((option) => option.value === value)) {
    options.push({ value, label: `相机 #${value}（不存在）` })
  }
  return options
}
