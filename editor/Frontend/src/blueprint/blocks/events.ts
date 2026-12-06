import * as Blockly from 'blockly/core'
import { CATEGORY_COLOURS, KEY_OPTIONS } from '../catalog'

const COLOUR = CATEGORY_COLOURS.events

/** 事件积木：帽子块，只有下一个语句连接。 */
export function registerEventBlocks(): void {
  Blockly.defineBlocksWithJsonArray([
    {
      type: 'bp_on_start',
      message0: '当游戏开始时',
      nextStatement: null,
      colour: COLOUR,
      tooltip: '游戏开始后执行一次',
    },
    {
      type: 'bp_on_tick',
      message0: '每帧执行',
      nextStatement: null,
      colour: COLOUR,
      tooltip: '每一帧执行一次',
    },
    {
      type: 'bp_on_key_down',
      message0: '当按下键 %1',
      args0: [{ type: 'field_dropdown', name: 'KEY', options: KEY_OPTIONS }],
      nextStatement: null,
      colour: COLOUR,
      tooltip: '按下指定键时执行；按住不放会重复触发',
    },
    {
      type: 'bp_on_key_up',
      message0: '当松开键 %1',
      args0: [{ type: 'field_dropdown', name: 'KEY', options: KEY_OPTIONS }],
      nextStatement: null,
      colour: COLOUR,
      tooltip: '松开指定键时执行一次',
    },
  ])
}
