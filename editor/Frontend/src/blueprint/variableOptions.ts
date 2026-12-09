import { ref } from 'vue'
import type { NodeFieldOption } from './types'

/** 当前文档的变量名；蓝图面板在文档/变量变化时更新，节点组件直接读这个 ref。 */
const names = ref<string[]>([])

export function setSceneVariables(list: string[]): void {
  names.value = list
}

export function variableSelectOptions(current?: string | number): NodeFieldOption[] {
  const options = names.value.map((name) => ({ value: name, label: name }))
  if (options.length === 0) options.push({ value: '', label: '（先在右栏新建变量）' })
  const value = current === undefined ? '' : String(current)
  if (value.length > 0 && !options.some((option) => option.value === value)) {
    options.push({ value, label: `${value}（已删除）` })
  }
  return options
}
