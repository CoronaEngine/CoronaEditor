import * as Blockly from 'blockly/core'
// 注册 Blockly 自带的变量、函数等积木；工具箱里的「变量 / 函数」分类依赖它们。
import 'blockly/blocks'
import * as zhHans from 'blockly/msg/zh-hans'
import { registerActionBlocks } from './actions'
import { registerControlBlocks } from './control'
import { registerEventBlocks } from './events'
import { registerLogicBlocks } from './logic'
import { registerMathBlocks } from './math'
import { registerTextBlocks } from './text'

let registered = false

/**
 * 注册全部蓝图积木（幂等）。内置积木的中文文案也在这一步设置，
 * 因此调用方必须在创建任何 Blockly 工作区之前调用一次。
 */
export function registerBlueprintBlocks(): void {
  if (registered) return
  registered = true
  Blockly.setLocale(zhHans as unknown as Record<string, string>)
  registerEventBlocks()
  registerActionBlocks()
  registerControlBlocks()
  registerMathBlocks()
  registerLogicBlocks()
  registerTextBlocks()
}

export { SceneDropdownField, refreshSceneFields, setSceneSource } from './sceneField'
