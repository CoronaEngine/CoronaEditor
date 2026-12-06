import * as Blockly from 'blockly/core'
import { CATEGORY_COLOURS } from '../catalog'

const COLOUR = CATEGORY_COLOURS.logic

/** 逻辑积木：比较、与或、非、真值。 */
export function registerLogicBlocks(): void {
  Blockly.defineBlocksWithJsonArray([
    {
      type: 'bp_compare',
      message0: '%1 %2 %3',
      args0: [
        { type: 'input_value', name: 'A', check: 'Number' },
        {
          type: 'field_dropdown',
          name: 'OP',
          options: [
            ['=', 'EQ'],
            ['≠', 'NEQ'],
            ['<', 'LT'],
            ['≤', 'LTE'],
            ['>', 'GT'],
            ['≥', 'GTE'],
          ],
        },
        { type: 'input_value', name: 'B', check: 'Number' },
      ],
      inputsInline: true,
      output: 'Boolean',
      colour: COLOUR,
      tooltip: '比较两个数字，得到真或假',
    },
    {
      type: 'bp_logic_op',
      message0: '%1 %2 %3',
      args0: [
        { type: 'input_value', name: 'A', check: 'Boolean' },
        {
          type: 'field_dropdown',
          name: 'OP',
          options: [
            ['且', 'AND'],
            ['或', 'OR'],
          ],
        },
        { type: 'input_value', name: 'B', check: 'Boolean' },
      ],
      inputsInline: true,
      output: 'Boolean',
      colour: COLOUR,
      tooltip: '两个条件同时成立（且）或任一成立（或）',
    },
    {
      type: 'bp_logic_not',
      message0: '非 %1',
      args0: [{ type: 'input_value', name: 'A', check: 'Boolean' }],
      inputsInline: true,
      output: 'Boolean',
      colour: COLOUR,
      tooltip: '把真变成假、假变成真',
    },
    {
      type: 'bp_value_bool',
      message0: '真值 %1',
      args0: [
        {
          type: 'field_dropdown',
          name: 'BOOL',
          options: [
            ['真', 'TRUE'],
            ['假', 'FALSE'],
          ],
        },
      ],
      output: 'Boolean',
      colour: COLOUR,
      tooltip: '固定的真或假',
    },
  ])
}
