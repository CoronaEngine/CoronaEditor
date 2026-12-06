/**
 * 积木库的纯数据描述：分类、颜色、ID 与中文名。
 *
 * 这里不 import Blockly，供文档检查、工具箱、测试共用，避免把 Blockly 拖进纯逻辑模块。
 */

export type BlueprintCategory =
  | 'events'
  | 'actions'
  | 'control'
  | 'math'
  | 'logic'
  | 'text'
  | 'variables'
  | 'functions'

export const CATEGORY_LABELS: Record<BlueprintCategory, string> = {
  events: '事件',
  actions: '动作',
  control: '流程',
  math: '数学',
  logic: '逻辑',
  text: '文本',
  variables: '变量',
  functions: '函数',
}

/** 与编辑器整体深色主题一致的分类配色。 */
export const CATEGORY_COLOURS: Record<BlueprintCategory, string> = {
  events: '#b45309',
  actions: '#1d4ed8',
  control: '#6d28d9',
  math: '#0e7490',
  logic: '#15803d',
  text: '#be185d',
  variables: '#a16207',
  functions: '#7e22ce',
}

/** 事件积木：帽子块，只有「下一个语句」连接。 */
export const EVENT_BLOCK_IDS = [
  'bp_on_start',
  'bp_on_tick',
  'bp_on_key_down',
  'bp_on_key_up',
] as const

export const ACTION_BLOCK_IDS = [
  'bp_move_actor',
  'bp_set_position',
  'bp_set_rotation',
  'bp_set_scale',
  'bp_set_visible',
  'bp_create_actor',
  'bp_destroy_actor',
  'bp_switch_camera',
  'bp_log',
  'bp_wait',
] as const

export const CONTROL_BLOCK_IDS = [
  'bp_if',
  'bp_if_else',
  'bp_repeat',
  'bp_while',
  'bp_break',
] as const

export const MATH_BLOCK_IDS = [
  'bp_value_number',
  'bp_arithmetic',
  'bp_math_round',
  'bp_random_int',
  'bp_random_float',
] as const

export const LOGIC_BLOCK_IDS = [
  'bp_compare',
  'bp_logic_op',
  'bp_logic_not',
  'bp_value_bool',
] as const

export const TEXT_BLOCK_IDS = [
  'bp_value_text',
  'bp_text_join',
  'bp_text_length',
  'bp_text_contains',
] as const

/** 全部自定义积木（变量与函数用 Blockly 原生分类，不在这里）。 */
export const BLUEPRINT_BLOCK_IDS: string[] = [
  ...EVENT_BLOCK_IDS,
  ...ACTION_BLOCK_IDS,
  ...CONTROL_BLOCK_IDS,
  ...MATH_BLOCK_IDS,
  ...LOGIC_BLOCK_IDS,
  ...TEXT_BLOCK_IDS,
]

/** 有输出的值块。 */
export const VALUE_BLOCK_IDS: string[] = [
  'bp_value_number',
  'bp_arithmetic',
  'bp_math_round',
  'bp_random_int',
  'bp_random_float',
  'bp_compare',
  'bp_logic_op',
  'bp_logic_not',
  'bp_value_bool',
  'bp_value_text',
  'bp_text_join',
  'bp_text_length',
  'bp_text_contains',
]

/** 可以接在语句序列里的积木（不含事件帽子块）。 */
export const STATEMENT_BLOCK_IDS: string[] = [
  ...ACTION_BLOCK_IDS,
  ...CONTROL_BLOCK_IDS,
]

export const BLOCK_LABELS: Record<string, string> = {
  bp_on_start: '当游戏开始时',
  bp_on_tick: '每帧执行',
  bp_on_key_down: '当按下键',
  bp_on_key_up: '当松开键',

  bp_move_actor: '移动对象',
  bp_set_position: '设置对象位置',
  bp_set_rotation: '设置对象旋转',
  bp_set_scale: '设置对象缩放',
  bp_set_visible: '显示/隐藏对象',
  bp_create_actor: '创建对象',
  bp_destroy_actor: '删除对象',
  bp_switch_camera: '切换相机',
  bp_log: '打印日志',
  bp_wait: '延时',

  bp_if: '如果',
  bp_if_else: '如果否则',
  bp_repeat: '重复 N 次',
  bp_while: '当条件成立重复',
  bp_break: '跳出循环',

  bp_value_number: '数字',
  bp_arithmetic: '四则运算',
  bp_math_round: '取整/绝对值',
  bp_random_int: '随机整数',
  bp_random_float: '随机小数',

  bp_compare: '比较',
  bp_logic_op: '与/或',
  bp_logic_not: '非',
  bp_value_bool: '真值',

  bp_value_text: '文本',
  bp_text_join: '拼接文本',
  bp_text_length: '文本长度',
  bp_text_contains: '文本包含',
}

export function blockLabel(type: string): string {
  return BLOCK_LABELS[type] ?? type
}

/** 键盘按键下拉：显示文本 → 引擎使用的键名。 */
export const KEY_OPTIONS: [string, string][] = [
  ['空格', 'Space'],
  ['回车', 'Enter'],
  ['Esc', 'Escape'],
  ['W', 'KeyW'],
  ['A', 'KeyA'],
  ['S', 'KeyS'],
  ['D', 'KeyD'],
  ['上', 'ArrowUp'],
  ['下', 'ArrowDown'],
  ['左', 'ArrowLeft'],
  ['右', 'ArrowRight'],
  ['J', 'KeyJ'],
  ['K', 'KeyK'],
]
