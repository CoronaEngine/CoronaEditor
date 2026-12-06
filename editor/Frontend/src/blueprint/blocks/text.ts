import * as Blockly from 'blockly/core'
import { CATEGORY_COLOURS } from '../catalog'

const COLOUR = CATEGORY_COLOURS.text

/** 文本积木：字面量、拼接、长度、包含。 */
export function registerTextBlocks(): void {
  Blockly.defineBlocksWithJsonArray([
    {
      type: 'bp_value_text',
      message0: '文本 %1',
      args0: [{ type: 'field_input', name: 'TEXT', text: '你好' }],
      output: 'String',
      colour: COLOUR,
      tooltip: '一段固定文本',
    },
    {
      type: 'bp_text_join',
      message0: '拼接 %1 和 %2',
      args0: [
        { type: 'input_value', name: 'A', check: 'String' },
        { type: 'input_value', name: 'B', check: 'String' },
      ],
      inputsInline: true,
      output: 'String',
      colour: COLOUR,
      tooltip: '把两个文本接成一个',
    },
    {
      type: 'bp_text_length',
      message0: '%1 的长度',
      args0: [{ type: 'input_value', name: 'TEXT', check: 'String' }],
      inputsInline: true,
      output: 'Number',
      colour: COLOUR,
      tooltip: '文本包含多少个字符',
    },
    {
      type: 'bp_text_contains',
      message0: '%1 包含 %2',
      args0: [
        { type: 'input_value', name: 'TEXT', check: 'String' },
        { type: 'input_value', name: 'PART', check: 'String' },
      ],
      inputsInline: true,
      output: 'Boolean',
      colour: COLOUR,
      tooltip: '前一段文本里是否出现后一段',
    },
  ])
}
