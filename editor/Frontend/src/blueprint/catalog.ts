/**
 * 蓝图节点库的纯数据描述：分类、颜色与键盘按键选项。
 *
 * 这里不 import Vue，供节点定义、检查逻辑与测试共用。
 */

export type BlueprintCategory = 'events' | 'actions' | 'variables' | 'control' | 'math' | 'logic' | 'text'

export const CATEGORY_LABELS: Record<BlueprintCategory, string> = {
  events: '事件',
  actions: '动作',
  variables: '变量',
  control: '流程',
  math: '数学',
  logic: '逻辑',
  text: '文本',
}

/** 与编辑器整体深色主题一致的分类配色。 */
export const CATEGORY_COLOURS: Record<BlueprintCategory, string> = {
  events: '#b45309',
  actions: '#1d4ed8',
  variables: '#0f766e',
  control: '#6d28d9',
  math: '#0e7490',
  logic: '#15803d',
  text: '#be185d',
}

export const CATEGORY_ORDER: BlueprintCategory[] = [
  'events',
  'actions',
  'variables',
  'control',
  'math',
  'logic',
  'text',
]

export function isBlueprintCategory(value: string): value is BlueprintCategory {
  return (CATEGORY_ORDER as string[]).includes(value)
}

/** 键盘按键下拉：显示文本 → 引擎使用的键名。 */
export const KEY_OPTIONS: { value: string; label: string }[] = [
  { value: 'Space', label: '空格' },
  { value: 'Enter', label: '回车' },
  { value: 'Escape', label: 'Esc' },
  { value: 'KeyW', label: 'W' },
  { value: 'KeyA', label: 'A' },
  { value: 'KeyS', label: 'S' },
  { value: 'KeyD', label: 'D' },
  { value: 'ArrowUp', label: '上' },
  { value: 'ArrowDown', label: '下' },
  { value: 'ArrowLeft', label: '左' },
  { value: 'ArrowRight', label: '右' },
  { value: 'KeyJ', label: 'J' },
  { value: 'KeyK', label: 'K' },
]

/** 端口类型 → 数据线颜色；执行线单独处理。 */
export const PORT_COLOURS = {
  exec: '#e5e7eb',
  number: '#22d3ee',
  text: '#f472b6',
  boolean: '#a3e635',
  any: '#a3a3a3',
} as const
