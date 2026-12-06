import type * as Blockly from 'blockly/core'
import { CATEGORY_COLOURS } from './catalog'

type ConnectionState = { shadow?: { type: string; fields?: Record<string, unknown> } }

const numberShadow = (value: number): ConnectionState => ({
  shadow: { type: 'bp_value_number', fields: { NUM: value } },
})

const textShadow = (value: string): ConnectionState => ({
  shadow: { type: 'bp_value_text', fields: { TEXT: value } },
})

const boolShadow = (value: 'TRUE' | 'FALSE'): ConnectionState => ({
  shadow: { type: 'bp_value_bool', fields: { BOOL: value } },
})

/**
 * 工具箱：8 个分类。变量与函数用 Blockly 原生的动态分类，
 * 其余六类是本项目自定义的积木。
 */
export const blueprintToolbox: Blockly.utils.toolbox.ToolboxInfo = {
  kind: 'categoryToolbox',
  contents: [
    {
      kind: 'category',
      name: '事件',
      colour: CATEGORY_COLOURS.events,
      contents: [
        { kind: 'block', type: 'bp_on_start' },
        { kind: 'block', type: 'bp_on_tick' },
        { kind: 'block', type: 'bp_on_key_down', fields: { KEY: 'Space' } },
        { kind: 'block', type: 'bp_on_key_up', fields: { KEY: 'Space' } },
      ],
    },
    {
      kind: 'category',
      name: '动作',
      colour: CATEGORY_COLOURS.actions,
      contents: [
        {
          kind: 'block',
          type: 'bp_move_actor',
          inputs: { DX: numberShadow(0), DY: numberShadow(0), DZ: numberShadow(0) },
        },
        {
          kind: 'block',
          type: 'bp_set_position',
          inputs: { X: numberShadow(0), Y: numberShadow(0), Z: numberShadow(0) },
        },
        {
          kind: 'block',
          type: 'bp_set_rotation',
          inputs: { PITCH: numberShadow(0), YAW: numberShadow(0), ROLL: numberShadow(0) },
        },
        {
          kind: 'block',
          type: 'bp_set_scale',
          inputs: { SX: numberShadow(1), SY: numberShadow(1), SZ: numberShadow(1) },
        },
        { kind: 'block', type: 'bp_set_visible' },
        {
          kind: 'block',
          type: 'bp_create_actor',
          inputs: { X: numberShadow(0), Y: numberShadow(0), Z: numberShadow(0) },
        },
        { kind: 'block', type: 'bp_destroy_actor' },
        { kind: 'block', type: 'bp_switch_camera' },
        { kind: 'block', type: 'bp_log', inputs: { TEXT: textShadow('你好') } },
        { kind: 'block', type: 'bp_wait', inputs: { SECONDS: numberShadow(1) } },
      ],
    },
    {
      kind: 'category',
      name: '流程',
      colour: CATEGORY_COLOURS.control,
      contents: [
        { kind: 'block', type: 'bp_if', inputs: { COND: boolShadow('TRUE') } },
        { kind: 'block', type: 'bp_if_else', inputs: { COND: boolShadow('TRUE') } },
        { kind: 'block', type: 'bp_repeat', inputs: { TIMES: numberShadow(3) } },
        { kind: 'block', type: 'bp_while', inputs: { COND: boolShadow('TRUE') } },
        { kind: 'block', type: 'bp_break' },
      ],
    },
    {
      kind: 'category',
      name: '数学',
      colour: CATEGORY_COLOURS.math,
      contents: [
        { kind: 'block', type: 'bp_value_number', fields: { NUM: 1 } },
        {
          kind: 'block',
          type: 'bp_arithmetic',
          fields: { OP: 'ADD' },
          inputs: { A: numberShadow(0), B: numberShadow(0) },
        },
        {
          kind: 'block',
          type: 'bp_math_round',
          fields: { OP: 'FLOOR' },
          inputs: { NUM: numberShadow(0) },
        },
        {
          kind: 'block',
          type: 'bp_random_int',
          inputs: { MIN: numberShadow(1), MAX: numberShadow(10) },
        },
        {
          kind: 'block',
          type: 'bp_random_float',
          inputs: { MIN: numberShadow(0), MAX: numberShadow(1) },
        },
      ],
    },
    {
      kind: 'category',
      name: '逻辑',
      colour: CATEGORY_COLOURS.logic,
      contents: [
        {
          kind: 'block',
          type: 'bp_compare',
          fields: { OP: 'EQ' },
          inputs: { A: numberShadow(0), B: numberShadow(0) },
        },
        {
          kind: 'block',
          type: 'bp_logic_op',
          fields: { OP: 'AND' },
          inputs: { A: boolShadow('TRUE'), B: boolShadow('FALSE') },
        },
        { kind: 'block', type: 'bp_logic_not', inputs: { A: boolShadow('TRUE') } },
        { kind: 'block', type: 'bp_value_bool', fields: { BOOL: 'TRUE' } },
      ],
    },
    {
      kind: 'category',
      name: '文本',
      colour: CATEGORY_COLOURS.text,
      contents: [
        { kind: 'block', type: 'bp_value_text', fields: { TEXT: '你好' } },
        {
          kind: 'block',
          type: 'bp_text_join',
          inputs: { A: textShadow('你好'), B: textShadow('世界') },
        },
        { kind: 'block', type: 'bp_text_length', inputs: { TEXT: textShadow('你好') } },
        {
          kind: 'block',
          type: 'bp_text_contains',
          inputs: { TEXT: textShadow('你好世界'), PART: textShadow('世界') },
        },
      ],
    },
    {
      kind: 'category',
      name: '变量',
      custom: 'VARIABLE',
      colour: CATEGORY_COLOURS.variables,
    },
    {
      kind: 'category',
      name: '函数',
      custom: 'PROCEDURE',
      colour: CATEGORY_COLOURS.functions,
    },
  ],
}
