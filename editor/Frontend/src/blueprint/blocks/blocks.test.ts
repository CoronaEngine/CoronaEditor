import { beforeAll, describe, expect, it } from 'vitest'
import * as Blockly from 'blockly/core'
import {
  BLUEPRINT_BLOCK_IDS,
  EVENT_BLOCK_IDS,
  STATEMENT_BLOCK_IDS,
  VALUE_BLOCK_IDS,
} from '../catalog'
import { defineBlueprintTheme } from '../theme'
import { blueprintToolbox } from '../toolbox'
import { registerBlueprintBlocks } from './index'

beforeAll(() => {
  registerBlueprintBlocks()
})

function headlessWorkspace(): Blockly.Workspace {
  return new Blockly.Workspace()
}

describe('block registration', () => {
  it('registers exactly the catalog ids once each', () => {
    expect(new Set(BLUEPRINT_BLOCK_IDS).size).toBe(BLUEPRINT_BLOCK_IDS.length)
    expect(BLUEPRINT_BLOCK_IDS).toHaveLength(32)
    for (const id of BLUEPRINT_BLOCK_IDS) {
      expect(Blockly.Blocks[id], `missing block ${id}`).toBeTruthy()
    }
  })

  it('is idempotent', () => {
    expect(() => registerBlueprintBlocks()).not.toThrow()
  })

  it('sets the Chinese locale for built-in blocks', () => {
    expect(Blockly.Msg['CONTROLS_IF_MSG_IF']).toBe('如果')
  })

  it('can instantiate every block in a headless workspace', () => {
    const workspace = headlessWorkspace()
    for (const id of BLUEPRINT_BLOCK_IDS) {
      const block = workspace.newBlock(id)
      expect(block.type).toBe(id)
      block.dispose(false)
    }
    workspace.dispose()
  })
})

describe('connection shapes', () => {
  it('makes event blocks hats with only a next connection', () => {
    const workspace = headlessWorkspace()
    for (const id of EVENT_BLOCK_IDS) {
      const block = workspace.newBlock(id)
      expect(block.previousConnection, id).toBeNull()
      expect(block.nextConnection, id).not.toBeNull()
      block.dispose(false)
    }
    workspace.dispose()
  })

  it('makes value blocks report an output', () => {
    const workspace = headlessWorkspace()
    for (const id of VALUE_BLOCK_IDS) {
      const block = workspace.newBlock(id)
      expect(block.outputConnection, id).not.toBeNull()
      expect(block.previousConnection, id).toBeNull()
      block.dispose(false)
    }
    workspace.dispose()
  })

  it('makes statement blocks chain in both directions', () => {
    const workspace = headlessWorkspace()
    for (const id of STATEMENT_BLOCK_IDS) {
      const block = workspace.newBlock(id)
      expect(block.previousConnection, id).not.toBeNull()
      expect(block.nextConnection, id).not.toBeNull()
      block.dispose(false)
    }
    workspace.dispose()
  })
})

describe('workspace round trip', () => {
  it('serializes and reloads an event chain unchanged', () => {
    const workspace = headlessWorkspace()
    const start = workspace.newBlock('bp_on_start')
    const log = workspace.newBlock('bp_log')
    start.nextConnection?.connect(log.previousConnection!)
    const text = workspace.newBlock('bp_value_text')
    text.setFieldValue('你好', 'TEXT')
    log.getInput('TEXT')?.connection?.connect(text.outputConnection!)

    const state = Blockly.serialization.workspaces.save(workspace)
    const reloaded = headlessWorkspace()
    Blockly.serialization.workspaces.load(state, reloaded)
    const second = Blockly.serialization.workspaces.save(reloaded)

    expect(second).toEqual(state)
    workspace.dispose()
    reloaded.dispose()
  })

  it('loads a realistic document with shadows and nested conditions', () => {
    const document = {
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'bp_on_start',
            id: 'b1',
            x: 60,
            y: 60,
            next: {
              block: {
                type: 'bp_log',
                id: 'b2',
                inputs: { TEXT: { shadow: { type: 'bp_value_text', id: 'b2s', fields: { TEXT: '游戏开始' } } } },
                next: {
                  block: {
                    type: 'bp_wait',
                    id: 'b3',
                    inputs: { SECONDS: { shadow: { type: 'bp_value_number', id: 'b3s', fields: { NUM: 1 } } } },
                  },
                },
              },
            },
          },
          {
            type: 'bp_on_tick',
            id: 'b4',
            x: 60,
            y: 320,
            next: {
              block: {
                type: 'bp_if',
                id: 'b5',
                inputs: {
                  COND: {
                    block: {
                      type: 'bp_compare',
                      id: 'b6',
                      fields: { OP: 'GT' },
                      inputs: {
                        A: { shadow: { type: 'bp_value_number', id: 'b6a', fields: { NUM: 1 } } },
                        B: { shadow: { type: 'bp_value_number', id: 'b6b', fields: { NUM: 0 } } },
                      },
                    },
                  },
                  DO: { block: { type: 'bp_log', id: 'b7' } },
                },
              },
            },
          },
        ],
      },
    }

    const workspace = headlessWorkspace()
    Blockly.serialization.workspaces.load(document, workspace)
    expect(workspace.getTopBlocks(false)).toHaveLength(2)
    expect(workspace.getBlockById('b2s')).toBeTruthy()
    expect(workspace.getBlockById('b6')?.getFieldValue('OP')).toBe('GT')

    const reloaded = headlessWorkspace()
    Blockly.serialization.workspaces.load(Blockly.serialization.workspaces.save(workspace), reloaded)
    expect(Blockly.serialization.workspaces.save(reloaded)).toEqual(
      Blockly.serialization.workspaces.save(workspace),
    )
    workspace.dispose()
    reloaded.dispose()
  })

  it('keeps an actor id that the scene no longer lists', () => {
    const workspace = headlessWorkspace()
    const block = workspace.newBlock('bp_destroy_actor')
    block.setFieldValue('7', 'ACTOR')
    const state = Blockly.serialization.workspaces.save(workspace)

    const reloaded = headlessWorkspace()
    Blockly.serialization.workspaces.load(state, reloaded)
    const restored = reloaded.getTopBlocks(false)[0]
    expect(restored.getField('ACTOR')?.getValue()).toBe('7')
    expect(restored.getField('ACTOR')?.getText()).toBe('#7')
    workspace.dispose()
    reloaded.dispose()
  })
})

describe('toolbox', () => {
  it('offers eight categories', () => {
    expect(blueprintToolbox.contents).toHaveLength(8)
    const categories = blueprintToolbox.contents as Array<{ name?: string }>
    expect(categories.map((category) => category.name)).toEqual([
      '事件',
      '动作',
      '流程',
      '数学',
      '逻辑',
      '文本',
      '变量',
      '函数',
    ])
  })

  it('only references registered block types, including shadows', () => {
    const referenced: string[] = []
    const visit = (items: unknown[]): void => {
      for (const item of items) {
        if (typeof item !== 'object' || item === null) continue
        const entry = item as Record<string, unknown>
        if (typeof entry.type === 'string') referenced.push(entry.type)
        if (entry.inputs && typeof entry.inputs === 'object') {
          for (const connection of Object.values(entry.inputs as Record<string, unknown>)) {
            const state = connection as { block?: { type?: string }; shadow?: { type?: string } }
            if (state.block?.type) referenced.push(state.block.type)
            if (state.shadow?.type) referenced.push(state.shadow.type)
          }
        }
        if (Array.isArray(entry.contents)) visit(entry.contents)
      }
    }
    visit(blueprintToolbox.contents)
    expect(referenced.length).toBeGreaterThan(32)
    for (const type of referenced) {
      expect(Blockly.Blocks[type], `toolbox references unknown block ${type}`).toBeTruthy()
    }
  })

  it('uses a theme that renders start hats', () => {
    const theme = defineBlueprintTheme()
    expect(theme.startHats).toBe(true)
    expect(theme.getComponentStyle('workspaceBackgroundColour')).toBe('#1e2126')
  })
})
