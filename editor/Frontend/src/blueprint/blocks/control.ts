import * as Blockly from 'blockly/core'
import { CATEGORY_COLOURS } from '../catalog'

const COLOUR = CATEGORY_COLOURS.control

/** 流程控制积木。 */
export function registerControlBlocks(): void {
  Blockly.defineBlocksWithJsonArray([
    {
      type: 'bp_if',
      message0: '如果 %1 那么',
      args0: [{ type: 'input_value', name: 'COND', check: 'Boolean' }],
      message1: '%1',
      args1: [{ type: 'input_statement', name: 'DO' }],
      previousStatement: null,
      nextStatement: null,
      colour: COLOUR,
      tooltip: '条件为真时执行其中的积木',
    },
    {
      type: 'bp_if_else',
      message0: '如果 %1 那么',
      args0: [{ type: 'input_value', name: 'COND', check: 'Boolean' }],
      message1: '%1',
      args1: [{ type: 'input_statement', name: 'DO' }],
      message2: '否则 %1',
      args2: [{ type: 'input_statement', name: 'ELSE' }],
      previousStatement: null,
      nextStatement: null,
      colour: COLOUR,
      tooltip: '条件为真执行上面一段，否则执行下面一段',
    },
    {
      type: 'bp_repeat',
      message0: '重复 %1 次',
      args0: [{ type: 'input_value', name: 'TIMES', check: 'Number' }],
      message1: '%1',
      args1: [{ type: 'input_statement', name: 'DO' }],
      previousStatement: null,
      nextStatement: null,
      colour: COLOUR,
      tooltip: '把其中的积木重复执行指定次数',
    },
    {
      type: 'bp_while',
      message0: '当 %1 成立时重复',
      args0: [{ type: 'input_value', name: 'COND', check: 'Boolean' }],
      message1: '%1',
      args1: [{ type: 'input_statement', name: 'DO' }],
      previousStatement: null,
      nextStatement: null,
      colour: COLOUR,
      tooltip: '条件一直为真时反复执行；注意别写成死循环',
    },
    {
      type: 'bp_break',
      message0: '跳出循环',
      previousStatement: null,
      nextStatement: null,
      colour: COLOUR,
      tooltip: '立即离开当前循环',
    },
  ])
}
