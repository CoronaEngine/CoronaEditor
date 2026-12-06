import * as Blockly from 'blockly/core'
import { CATEGORY_COLOURS } from '../catalog'
import { SceneDropdownField } from './sceneField'

const COLOUR = CATEGORY_COLOURS.actions

const DEFAULT_MODEL = 'assets/wolf/fbx/Wolf.fbx'

// SceneDropdownField 覆写了校验与文本方法，类型上和 Blockly.Field<string> 不完全同构；
// 运行时对象仍是该子类，刷新字段时按 instanceof 识别。
function actorField(): Blockly.Field<string> {
  return new SceneDropdownField('actor') as unknown as Blockly.Field<string>
}

function cameraField(): Blockly.Field<string> {
  return new SceneDropdownField('camera') as unknown as Blockly.Field<string>
}

/** 动作积木：接在事件或其它语句后面的序列块。 */
export function registerActionBlocks(): void {
  Blockly.Blocks['bp_move_actor'] = {
    init(this: Blockly.Block) {
      this.appendDummyInput()
        .appendField('移动对象')
        .appendField(actorField(), 'ACTOR')
      this.appendValueInput('DX').setCheck('Number').appendField('x')
      this.appendValueInput('DY').setCheck('Number').appendField('y')
      this.appendValueInput('DZ').setCheck('Number').appendField('z')
      this.setInputsInline(true)
      this.setPreviousStatement(true)
      this.setNextStatement(true)
      this.setColour(COLOUR)
      this.setTooltip('让对象按世界坐标位移（单位：米）')
    },
  }

  Blockly.Blocks['bp_set_position'] = {
    init(this: Blockly.Block) {
      this.appendDummyInput()
        .appendField('把')
        .appendField(actorField(), 'ACTOR')
        .appendField('位置设为')
      this.appendValueInput('X').setCheck('Number').appendField('x')
      this.appendValueInput('Y').setCheck('Number').appendField('y')
      this.appendValueInput('Z').setCheck('Number').appendField('z')
      this.setInputsInline(true)
      this.setPreviousStatement(true)
      this.setNextStatement(true)
      this.setColour(COLOUR)
      this.setTooltip('把对象放到指定位置（单位：米）')
    },
  }

  Blockly.Blocks['bp_set_rotation'] = {
    init(this: Blockly.Block) {
      this.appendDummyInput()
        .appendField('把')
        .appendField(actorField(), 'ACTOR')
        .appendField('旋转设为')
      this.appendValueInput('PITCH').setCheck('Number').appendField('俯仰')
      this.appendValueInput('YAW').setCheck('Number').appendField('偏航')
      this.appendValueInput('ROLL').setCheck('Number').appendField('翻滚')
      this.setInputsInline(true)
      this.setPreviousStatement(true)
      this.setNextStatement(true)
      this.setColour(COLOUR)
      this.setTooltip('设置对象的欧拉角（单位：度）')
    },
  }

  Blockly.Blocks['bp_set_scale'] = {
    init(this: Blockly.Block) {
      this.appendDummyInput()
        .appendField('把')
        .appendField(actorField(), 'ACTOR')
        .appendField('缩放设为')
      this.appendValueInput('SX').setCheck('Number').appendField('x')
      this.appendValueInput('SY').setCheck('Number').appendField('y')
      this.appendValueInput('SZ').setCheck('Number').appendField('z')
      this.setInputsInline(true)
      this.setPreviousStatement(true)
      this.setNextStatement(true)
      this.setColour(COLOUR)
      this.setTooltip('设置对象的缩放倍数，1 表示原始大小')
    },
  }

  Blockly.Blocks['bp_set_visible'] = {
    init(this: Blockly.Block) {
      this.appendDummyInput()
        .appendField('把')
        .appendField(actorField(), 'ACTOR')
        .appendField('状态设为')
        .appendField(
          new Blockly.FieldDropdown([
            ['显示', 'TRUE'],
            ['隐藏', 'FALSE'],
          ]),
          'VISIBLE',
        )
      this.setPreviousStatement(true)
      this.setNextStatement(true)
      this.setColour(COLOUR)
      this.setTooltip('显示或隐藏对象')
    },
  }

  Blockly.Blocks['bp_create_actor'] = {
    init(this: Blockly.Block) {
      this.appendDummyInput()
        .appendField('创建对象 模型')
        .appendField(new Blockly.FieldTextInput(DEFAULT_MODEL), 'MODEL')
      this.appendValueInput('X').setCheck('Number').appendField('位置 x')
      this.appendValueInput('Y').setCheck('Number').appendField('位置 y')
      this.appendValueInput('Z').setCheck('Number').appendField('位置 z')
      this.setInputsInline(true)
      this.setPreviousStatement(true)
      this.setNextStatement(true)
      this.setColour(COLOUR)
      this.setTooltip('按模型路径创建对象；模型需先在资产面板导入')
    },
  }

  Blockly.Blocks['bp_destroy_actor'] = {
    init(this: Blockly.Block) {
      this.appendDummyInput()
        .appendField('删除对象')
        .appendField(actorField(), 'ACTOR')
      this.setPreviousStatement(true)
      this.setNextStatement(true)
      this.setColour(COLOUR)
      this.setTooltip('从场景里删除该对象')
    },
  }

  Blockly.Blocks['bp_switch_camera'] = {
    init(this: Blockly.Block) {
      this.appendDummyInput()
        .appendField('切换相机')
        .appendField(cameraField(), 'CAMERA')
      this.setPreviousStatement(true)
      this.setNextStatement(true)
      this.setColour(COLOUR)
      this.setTooltip('把当前渲染相机切换成指定相机')
    },
  }

  Blockly.Blocks['bp_log'] = {
    init(this: Blockly.Block) {
      this.appendValueInput('TEXT')
        .setCheck(['String', 'Number', 'Boolean'])
        .appendField('打印日志')
      this.setPreviousStatement(true)
      this.setNextStatement(true)
      this.setColour(COLOUR)
      this.setTooltip('把内容输出到运行日志')
    },
  }

  Blockly.Blocks['bp_wait'] = {
    init(this: Blockly.Block) {
      this.appendValueInput('SECONDS').setCheck('Number').appendField('延时')
      this.appendDummyInput().appendField('秒')
      this.setInputsInline(true)
      this.setPreviousStatement(true)
      this.setNextStatement(true)
      this.setColour(COLOUR)
      this.setTooltip('暂停该蓝图一段时间（单位：秒）')
    },
  }
}

