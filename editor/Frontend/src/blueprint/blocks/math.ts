import * as Blockly from 'blockly/core'
import { CATEGORY_COLOURS } from '../catalog'

const COLOUR = CATEGORY_COLOURS.math

/** 数学积木：数值字面量、四则运算、取整与随机。 */
export function registerMathBlocks(): void {
  Blockly.defineBlocksWithJsonArray([
    {
      type: 'bp_value_number',
      message0: '数字 %1',
      args0: [{ type: 'field_number', name: 'NUM', value: 0 }],
      output: 'Number',
      colour: COLOUR,
      tooltip: '一个固定的数字',
    },
    {
      type: 'bp_arithmetic',
      message0: '%1 %2 %3',
      args0: [
        { type: 'input_value', name: 'A', check: 'Number' },
        {
          type: 'field_dropdown',
          name: 'OP',
          options: [
            ['+', 'ADD'],
            ['-', 'SUB'],
            ['×', 'MUL'],
            ['÷', 'DIV'],
            ['%', 'MOD'],
            ['^', 'POW'],
          ],
        },
        { type: 'input_value', name: 'B', check: 'Number' },
      ],
      inputsInline: true,
      output: 'Number',
      colour: COLOUR,
      tooltip: '两个数字做加减乘除、取余或乘方',
    },
    {
      type: 'bp_math_round',
      message0: '%1 %2',
      args0: [
        {
          type: 'field_dropdown',
          name: 'OP',
          options: [
            ['取整', 'FLOOR'],
            ['四舍五入', 'ROUND'],
            ['向上取整', 'CEIL'],
            ['绝对值', 'ABS'],
            ['平方根', 'SQRT'],
          ],
        },
        { type: 'input_value', name: 'NUM', check: 'Number' },
      ],
      inputsInline: true,
      output: 'Number',
      colour: COLOUR,
      tooltip: '对数字做取整、绝对值或开方',
    },
    {
      type: 'bp_random_int',
      message0: '在 %1 到 %2 之间取随机整数',
      args0: [
        { type: 'input_value', name: 'MIN', check: 'Number' },
        { type: 'input_value', name: 'MAX', check: 'Number' },
      ],
      inputsInline: true,
      output: 'Number',
      colour: COLOUR,
      tooltip: '包含两端的随机整数',
    },
    {
      type: 'bp_random_float',
      message0: '在 %1 到 %2 之间取随机小数',
      args0: [
        { type: 'input_value', name: 'MIN', check: 'Number' },
        { type: 'input_value', name: 'MAX', check: 'Number' },
      ],
      inputsInline: true,
      output: 'Number',
      colour: COLOUR,
      tooltip: '在区间内取随机小数',
    },
  ])
}
