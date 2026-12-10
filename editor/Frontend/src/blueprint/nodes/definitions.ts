import { KEY_OPTIONS } from '../catalog'
import type { NodeDefinition, NodeFieldDef, NodePortDef } from '../types'

const exec = (id: string, label = '执行'): NodePortDef => ({ id, label, type: 'exec' })
const num = (id: string, label: string, fallback = 0): NodePortDef => ({
  id,
  label,
  type: 'number',
  default: fallback,
})
const text = (id: string, label: string, fallback = ''): NodePortDef => ({
  id,
  label,
  type: 'text',
  default: fallback,
})
const bool = (id: string, label: string, fallback = 'false'): NodePortDef => ({
  id,
  label,
  type: 'boolean',
  default: fallback,
})
const any = (id: string, label: string, fallback: string | number = ''): NodePortDef => ({
  id,
  label,
  type: 'any',
  default: fallback,
})

const numberOut = (id = 'value', label = '结果'): NodePortDef => ({ id, label, type: 'number' })
const textOut = (id = 'value', label = '结果'): NodePortDef => ({ id, label, type: 'text' })
const boolOut = (id = 'value', label = '结果'): NodePortDef => ({ id, label, type: 'boolean' })
const anyOut = (id = 'value', label = '结果'): NodePortDef => ({ id, label, type: 'any' })

const select = (
  id: string,
  label: string,
  options: { value: string; label: string }[],
  fallback: string,
): NodeFieldDef => ({ id, kind: 'select', label, options, default: fallback })

const numberField = (id: string, label: string, fallback: number): NodeFieldDef => ({
  id,
  kind: 'number',
  label,
  default: fallback,
})

const textField = (id: string, label: string, fallback: string): NodeFieldDef => ({
  id,
  kind: 'text',
  label,
  default: fallback,
})

const actorField = (): NodeFieldDef => ({ id: 'ACTOR', kind: 'actor', label: '对象', default: '0' })
const variableField = (): NodeFieldDef => ({ id: 'VAR', kind: 'variable', label: '变量', default: '' })

const BOOL_OPTIONS = [
  { value: 'true', label: '真' },
  { value: 'false', label: '假' },
]

const MOUSE_BUTTON_OPTIONS = [
  { value: 'left', label: '左键' },
  { value: 'right', label: '右键' },
  { value: 'middle', label: '中键' },
]

const ARITHMETIC_OPTIONS = [
  { value: 'ADD', label: '+' },
  { value: 'SUB', label: '-' },
  { value: 'MUL', label: '×' },
  { value: 'DIV', label: '÷' },
  { value: 'MOD', label: '%' },
  { value: 'POW', label: '^' },
]

/**
 * 全部蓝图节点（37 个）。
 *
 * 事件节点没有执行输入，是执行流的起点；动作与流程节点左侧是执行输入，
 * 右侧是执行输出；数学/逻辑/文本节点只有数据端口。
 */
export const NODE_DEFINITIONS: NodeDefinition[] = [
  // ---- 事件 ---------------------------------------------------------------
  {
    type: 'on_start',
    label: '当游戏开始',
    category: 'events',
    tooltip: '游戏开始后执行一次',
    inputs: [],
    outputs: [exec('then', '开始')],
  },
  {
    type: 'on_tick',
    label: '每帧执行',
    category: 'events',
    tooltip: '每一帧执行一次',
    inputs: [],
    outputs: [exec('then', '每帧')],
  },
  {
    type: 'on_key_down',
    label: '当按下键',
    category: 'events',
    tooltip: '按下指定键时执行；按住不放会重复触发',
    inputs: [],
    outputs: [exec('then', '按下')],
    fields: [{ id: 'KEY', kind: 'key', label: '按键', options: KEY_OPTIONS, default: 'Space' }],
  },
  {
    type: 'on_key_up',
    label: '当松开键',
    category: 'events',
    tooltip: '松开指定键时执行一次',
    inputs: [],
    outputs: [exec('then', '松开')],
    fields: [{ id: 'KEY', kind: 'key', label: '按键', options: KEY_OPTIONS, default: 'Space' }],
  },
  {
    type: 'on_interact',
    label: '当交互',
    category: 'events',
    tooltip: '靠近可交互对象并按 E 时执行',
    inputs: [],
    outputs: [exec('then', '交互')],
  },
  {
    type: 'on_message',
    label: '当收到消息',
    category: 'events',
    tooltip: '收到广播消息时执行',
    inputs: [],
    outputs: [exec('then', '收到')],
    fields: [textField('MESSAGE', '消息', 'ping')],
  },
  {
    type: 'on_mouse_down',
    label: '当鼠标按下',
    category: 'events',
    tooltip: '按下鼠标键时执行',
    inputs: [],
    outputs: [exec('then', '按下')],
    fields: [select('BUTTON', '鼠标键', MOUSE_BUTTON_OPTIONS, 'left')],
  },
  {
    type: 'on_mouse_up',
    label: '当鼠标松开',
    category: 'events',
    tooltip: '松开鼠标键时执行',
    inputs: [],
    outputs: [exec('then', '松开')],
    fields: [select('BUTTON', '鼠标键', MOUSE_BUTTON_OPTIONS, 'left')],
  },
  {
    type: 'on_animation_end',
    label: '当动画结束',
    category: 'events',
    tooltip: '指定对象的非循环动画播放到结尾时执行一次',
    inputs: [],
    outputs: [exec('then', '结束')],
    fields: [actorField()],
  },
  {
    type: 'on_asset_ready',
    label: '当对象就绪',
    category: 'events',
    tooltip: '指定对象的模型和动画加载完成时执行一次',
    inputs: [],
    outputs: [exec('then', '就绪')],
    fields: [actorField()],
  },
  {
    type: 'on_trigger_enter',
    label: '当进入区域',
    category: 'events',
    tooltip: '对象进入 game.json 配置的触发区域时执行一次',
    inputs: [],
    outputs: [exec('then', '进入')],
    fields: [actorField()],
  },
  {
    type: 'on_trigger_exit',
    label: '当离开区域',
    category: 'events',
    tooltip: '对象离开触发区域时执行一次',
    inputs: [],
    outputs: [exec('then', '离开')],
    fields: [actorField()],
  },

  // ---- 动作 ---------------------------------------------------------------
  {
    type: 'move_actor',
    label: '移动对象',
    category: 'actions',
    tooltip: '按世界坐标位移移动对象（单位：米）',
    inputs: [exec('exec'), num('DX', 'x'), num('DY', 'y'), num('DZ', 'z')],
    outputs: [exec('then')],
    fields: [actorField()],
  },
  {
    type: 'set_position',
    label: '设置对象位置',
    category: 'actions',
    tooltip: '把对象放到指定位置（单位：米）',
    inputs: [exec('exec'), num('X', 'x'), num('Y', 'y'), num('Z', 'z')],
    outputs: [exec('then')],
    fields: [actorField()],
  },
  {
    type: 'set_rotation',
    label: '设置对象旋转',
    category: 'actions',
    tooltip: '设置对象的欧拉角（单位：度）',
    inputs: [exec('exec'), num('PITCH', '俯仰'), num('YAW', '偏航'), num('ROLL', '翻滚')],
    outputs: [exec('then')],
    fields: [actorField()],
  },
  {
    type: 'set_scale',
    label: '设置对象缩放',
    category: 'actions',
    tooltip: '设置对象的缩放倍数，1 表示原始大小',
    inputs: [exec('exec'), num('SX', 'x', 1), num('SY', 'y', 1), num('SZ', 'z', 1)],
    outputs: [exec('then')],
    fields: [actorField()],
  },
  {
    type: 'set_visible',
    label: '显示/隐藏对象',
    category: 'actions',
    tooltip: '显示或隐藏对象',
    inputs: [exec('exec')],
    outputs: [exec('then')],
    fields: [
      actorField(),
      select(
        'VISIBLE',
        '状态',
        [
          { value: 'true', label: '显示' },
          { value: 'false', label: '隐藏' },
        ],
        'true',
      ),
    ],
  },
  {
    type: 'create_actor',
    label: '创建对象',
    category: 'actions',
    tooltip: '按模型路径创建对象；模型需先在资产面板导入',
    inputs: [exec('exec'), num('X', 'x'), num('Y', 'y'), num('Z', 'z')],
    outputs: [exec('then')],
    fields: [textField('MODEL', '模型', 'assets/wolf/fbx/Wolf.fbx')],
  },
  {
    type: 'destroy_actor',
    label: '删除对象',
    category: 'actions',
    tooltip: '从场景里删除该对象',
    inputs: [exec('exec')],
    outputs: [exec('then')],
    fields: [actorField()],
  },
  {
    type: 'switch_camera',
    label: '切换相机',
    category: 'actions',
    tooltip: '把当前渲染相机切换成场景里的第几个相机（从 0 数）',
    inputs: [exec('exec')],
    outputs: [exec('then')],
    fields: [numberField('CAMERA_INDEX', '相机序号', 0)],
  },
  {
    type: 'log',
    label: '打印日志',
    category: 'actions',
    tooltip: '把内容输出到运行日志',
    inputs: [exec('exec'), any('TEXT', '内容', '你好')],
    outputs: [exec('then')],
  },
  {
    type: 'win',
    label: '胜利',
    category: 'actions',
    tooltip: '宣布胜利并结束本关',
    inputs: [exec('exec')],
    outputs: [exec('then')],
  },
  {
    type: 'lose',
    label: '失败',
    category: 'actions',
    tooltip: '宣布失败并结束本关',
    inputs: [exec('exec')],
    outputs: [exec('then')],
  },
  {
    type: 'set_hud',
    label: '设置界面文字',
    category: 'actions',
    tooltip: '把文字写进界面槽位；分数/血量用变量拼',
    inputs: [exec('exec'), text('SLOT', '槽位', '分数'), any('TEXT', '内容', '')],
    outputs: [exec('then')],
  },
  {
    type: 'broadcast',
    label: '广播消息',
    category: 'actions',
    tooltip: '向所有蓝图广播一条消息',
    inputs: [exec('exec'), text('MESSAGE', '消息', 'ping')],
    outputs: [exec('then')],
  },
  {
    type: 'pause_animation',
    label: '暂停/继续动画',
    category: 'actions',
    tooltip: '冻结或恢复对象的动画播放',
    inputs: [exec('exec')],
    outputs: [exec('then')],
    fields: [actorField(), select('PAUSED', '暂停', BOOL_OPTIONS, 'true')],
  },
  {
    type: 'stop_animation',
    label: '停止动画',
    category: 'actions',
    tooltip: '停止播放并回到绑定姿态',
    inputs: [exec('exec')],
    outputs: [exec('then')],
    fields: [actorField()],
  },
  {
    type: 'set_animation_speed',
    label: '设置动画速度',
    category: 'actions',
    tooltip: '0 冻结，1 正常，2 两倍速',
    inputs: [exec('exec'), num('SPEED', '速度', 1)],
    outputs: [exec('then')],
    fields: [actorField()],
  },
  {
    type: 'set_animation_loop',
    label: '设置动画循环',
    category: 'actions',
    tooltip: '关闭循环后播完会触发「当动画结束」',
    inputs: [exec('exec')],
    outputs: [exec('then')],
    fields: [actorField(), select('LOOP', '循环', BOOL_OPTIONS, 'true')],
  },
  {
    type: 'wait',
    label: '延时',
    category: 'actions',
    tooltip: '暂停该蓝图一段时间（单位：秒）',
    inputs: [exec('exec'), num('SECONDS', '秒', 1)],
    outputs: [exec('then')],
  },
  {
    type: 'play_animation',
    label: '播放动画',
    category: 'actions',
    tooltip: '让对象播放模型自带的动画片段',
    inputs: [exec('exec'), num('BLEND', '过渡秒数', 0.2)],
    outputs: [exec('then')],
    fields: [actorField(), textField('CLIP', '动画名', '')],
  },
  {
    type: 'play_sound',
    label: '播放音效',
    category: 'actions',
    tooltip: '播放一个音频文件；来源对象留空表示场景音',
    inputs: [exec('exec'), num('VOLUME', '音量', 1)],
    outputs: [exec('then')],
    fields: [
      textField('PATH', '音频', ''),
      select(
        'LOOP',
        '循环',
        [
          { value: 'true', label: '循环' },
          { value: 'false', label: '一次' },
        ],
        'false',
      ),
      { id: 'SOURCE', kind: 'actor', label: '来源对象', default: '0' },
    ],
  },
  {
    type: 'get_position',
    label: '对象位置',
    category: 'actions',
    tooltip: '读取对象当前的世界坐标（米）',
    inputs: [],
    outputs: [numberOut('X', 'x'), numberOut('Y', 'y'), numberOut('Z', 'z')],
    fields: [actorField()],
  },

  // ---- 变量 ---------------------------------------------------------------
  {
    type: 'set_var',
    label: '设置变量',
    category: 'variables',
    tooltip: '把变量设成指定内容；没有变量时先在右栏新建',
    inputs: [exec('exec'), any('VALUE', '值', '')],
    outputs: [exec('then')],
    fields: [variableField()],
  },
  {
    type: 'change_var',
    label: '修改变量',
    category: 'variables',
    tooltip: '在变量原来的数值上加减乘',
    inputs: [exec('exec'), num('VALUE', '值', 1)],
    outputs: [exec('then')],
    fields: [
      variableField(),
      select(
        'OP',
        '运算',
        [
          { value: 'ADD', label: '+' },
          { value: 'SUB', label: '-' },
          { value: 'MUL', label: '×' },
        ],
        'ADD',
      ),
    ],
  },
  {
    type: 'get_var',
    label: '变量值',
    category: 'variables',
    tooltip: '读取变量的当前值',
    inputs: [],
    outputs: [anyOut('value', '值')],
    fields: [variableField()],
  },

  // ---- 流程 ---------------------------------------------------------------
  {
    type: 'branch',
    label: '分支',
    category: 'control',
    tooltip: '条件为真走「真」出口，否则走「假」出口',
    inputs: [exec('exec'), bool('COND', '条件', 'true')],
    outputs: [exec('then', '真'), exec('else', '假')],
  },
  {
    type: 'repeat',
    label: '重复',
    category: 'control',
    tooltip: '把「循环体」重复执行指定次数，结束后走「结束」',
    inputs: [exec('exec'), num('TIMES', '次数', 3)],
    outputs: [exec('body', '循环体'), exec('done', '结束')],
  },
  {
    type: 'while',
    label: '当条件成立重复',
    category: 'control',
    tooltip: '条件为真时反复执行「循环体」，为假后走「结束」',
    inputs: [exec('exec'), bool('COND', '条件', 'true')],
    outputs: [exec('body', '循环体'), exec('done', '结束')],
  },
  {
    type: 'break',
    label: '跳出循环',
    category: 'control',
    tooltip: '立即离开当前循环',
    inputs: [exec('exec')],
    outputs: [],
  },

  // ---- 数学 ---------------------------------------------------------------
  {
    type: 'number',
    label: '数字',
    category: 'math',
    tooltip: '一个固定的数字',
    inputs: [],
    outputs: [numberOut()],
    fields: [numberField('NUM', '值', 0)],
  },
  {
    type: 'arithmetic',
    label: '四则运算',
    category: 'math',
    tooltip: '两个数字做加减乘除、取余或乘方',
    inputs: [num('A', 'A', 0), num('B', 'B', 0)],
    outputs: [numberOut()],
    fields: [select('OP', '运算', ARITHMETIC_OPTIONS, 'ADD')],
  },
  {
    type: 'math_round',
    label: '取整/绝对值',
    category: 'math',
    tooltip: '对数字做取整、绝对值或开方',
    inputs: [num('NUM', '数字', 0)],
    outputs: [numberOut()],
    fields: [
      select(
        'OP',
        '运算',
        [
          { value: 'FLOOR', label: '取整' },
          { value: 'ROUND', label: '四舍五入' },
          { value: 'CEIL', label: '向上取整' },
          { value: 'ABS', label: '绝对值' },
          { value: 'SQRT', label: '平方根' },
        ],
        'FLOOR',
      ),
    ],
  },
  {
    type: 'random_int',
    label: '随机整数',
    category: 'math',
    tooltip: '包含两端的随机整数',
    inputs: [num('MIN', '最小', 1), num('MAX', '最大', 10)],
    outputs: [numberOut()],
  },
  {
    type: 'random_float',
    label: '随机小数',
    category: 'math',
    tooltip: '在区间内取随机小数',
    inputs: [num('MIN', '最小', 0), num('MAX', '最大', 1)],
    outputs: [numberOut()],
  },

  // ---- 逻辑 ---------------------------------------------------------------
  {
    type: 'compare',
    label: '比较',
    category: 'logic',
    tooltip: '比较两个数字，得到真或假',
    inputs: [num('A', 'A', 0), num('B', 'B', 0)],
    outputs: [boolOut()],
    fields: [
      select(
        'OP',
        '比较',
        [
          { value: 'EQ', label: '=' },
          { value: 'NEQ', label: '≠' },
          { value: 'LT', label: '<' },
          { value: 'LTE', label: '≤' },
          { value: 'GT', label: '>' },
          { value: 'GTE', label: '≥' },
        ],
        'EQ',
      ),
    ],
  },
  {
    type: 'logic_op',
    label: '与/或',
    category: 'logic',
    tooltip: '两个条件同时成立（且）或任一成立（或）',
    inputs: [bool('A', 'A', 'true'), bool('B', 'B', 'false')],
    outputs: [boolOut()],
    fields: [
      select(
        'OP',
        '运算',
        [
          { value: 'AND', label: '且' },
          { value: 'OR', label: '或' },
        ],
        'AND',
      ),
    ],
  },
  {
    type: 'not',
    label: '非',
    category: 'logic',
    tooltip: '把真变成假、假变成真',
    inputs: [bool('A', '条件', 'true')],
    outputs: [boolOut()],
  },
  {
    type: 'bool',
    label: '真值',
    category: 'logic',
    tooltip: '固定的真或假',
    inputs: [],
    outputs: [boolOut()],
    fields: [
      select(
        'BOOL',
        '值',
        [
          { value: 'true', label: '真' },
          { value: 'false', label: '假' },
        ],
        'true',
      ),
    ],
  },

  // ---- 文本 ---------------------------------------------------------------
  {
    type: 'text',
    label: '文本',
    category: 'text',
    tooltip: '一段固定文本',
    inputs: [],
    outputs: [textOut()],
    fields: [textField('TEXT', '值', '你好')],
  },
  {
    type: 'join',
    label: '拼接文本',
    category: 'text',
    tooltip: '把两个文本接成一个',
    inputs: [text('A', 'A', '你好'), text('B', 'B', '世界')],
    outputs: [textOut()],
  },
  {
    type: 'length',
    label: '文本长度',
    category: 'text',
    tooltip: '文本包含多少个字符',
    inputs: [text('TEXT', '文本', '你好')],
    outputs: [numberOut()],
  },
  {
    type: 'contains',
    label: '文本包含',
    category: 'text',
    tooltip: '前一段文本里是否出现后一段',
    inputs: [text('TEXT', '文本', '你好世界'), text('PART', '部分', '世界')],
    outputs: [boolOut()],
  },
]

const DEFINITION_MAP = new Map<string, NodeDefinition>(
  NODE_DEFINITIONS.map((definition) => [definition.type, definition]),
)

export function nodeDefinition(type: string): NodeDefinition | null {
  return DEFINITION_MAP.get(type) ?? null
}

export function nodeTypes(): string[] {
  return NODE_DEFINITIONS.map((definition) => definition.type)
}

/** 节点上某个端口的定义；找不到返回 null。 */
export function nodePort(
  type: string,
  portId: string,
  direction: 'input' | 'output',
): NodePortDef | null {
  const definition = nodeDefinition(type)
  if (!definition) return null
  const ports = direction === 'input' ? definition.inputs : definition.outputs
  return ports.find((port) => port.id === portId) ?? null
}

/** 新节点的初始字段：固定参数的默认值 + 数据输入的字面量。 */
export function defaultFields(type: string): Record<string, string | number> {
  const definition = nodeDefinition(type)
  if (!definition) return {}
  const fields: Record<string, string | number> = {}
  for (const field of definition.fields ?? []) fields[field.id] = field.default
  for (const port of definition.inputs) {
    if (port.type !== 'exec' && port.default !== undefined) fields[port.id] = port.default
  }
  return fields
}
