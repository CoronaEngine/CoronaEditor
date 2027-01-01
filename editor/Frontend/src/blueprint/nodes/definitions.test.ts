import { describe, expect, it } from 'vitest'
import { CATEGORY_ORDER, isBlueprintCategory } from '../catalog'
import {
  NODE_DEFINITIONS,
  defaultFields,
  nodeDefinition,
  nodePort,
  nodeTypes,
} from './definitions'

describe('node definitions', () => {
  it('loads Python and reflected nodes with unique types', () => {
    expect(new Set(NODE_DEFINITIONS.map(node => node.source))).toEqual(new Set(['python', 'engine']))
    expect(new Set(nodeTypes()).size).toBe(NODE_DEFINITIONS.length)
  })

  it('uses only known categories', () => {
    for (const definition of NODE_DEFINITIONS) {
      expect(isBlueprintCategory(definition.category), definition.type).toBe(true)
    }
    for (const category of CATEGORY_ORDER) {
      expect(NODE_DEFINITIONS.some((definition) => definition.category === category), category).toBe(
        true,
      )
    }
  })

  it('gives every node unique port ids', () => {
    for (const definition of NODE_DEFINITIONS) {
      const ids = [
        ...definition.inputs.map((port) => port.id),
        ...definition.outputs.map((port) => port.id),
      ]
      expect(new Set(ids).size, definition.type).toBe(ids.length)
    }
  })

  it('makes event nodes execute-entry points', () => {
    const events = NODE_DEFINITIONS.filter((definition) => definition.category === 'events')
    expect(events.map((event) => event.type)).toEqual(expect.arrayContaining([
      'on_start', 'on_tick', 'on_control', 'on_key_down', 'on_key_up', 'on_interact',
      'on_mouse_down', 'on_mouse_up', 'on_message', 'on_asset_ready', 'on_animation_end',
      'on_trigger_enter', 'on_trigger_exit',
    ]))
    for (const event of events) {
      expect(event.inputs.some((port) => port.type === 'exec'), event.type).toBe(false)
      expect(event.outputs.some((port) => port.type === 'exec'), event.type).toBe(true)
    }
  })

  it('gives actions and flow nodes an execution input', () => {
    const execNodes = NODE_DEFINITIONS.filter(
      (definition) => definition.category === 'actions' || definition.category === 'control',
    )
    expect(execNodes.length).toBeGreaterThan(0)
    for (const node of execNodes) {
      if (node.type === 'branch' || node.type === 'repeat' || node.type === 'while') {
        expect(node.inputs.some((port) => port.type === 'exec'), node.type).toBe(true)
      }
    }
  })

  it('resolves definitions and ports', () => {
    expect(nodeDefinition('on_start')?.label).toBe('当游戏开始')
    expect(nodeDefinition('nope')).toBeNull()
    expect(nodePort('on_start', 'then', 'output')?.type).toBe('exec')
    expect(nodePort('on_start', 'then', 'input')).toBeNull()
    expect(nodePort('add', 'A', 'input')).toBeNull()
  })

  it('builds default fields from pickers and data-input literals', () => {
    const fields = defaultFields('move_actor')
    expect(fields).toEqual({ ACTOR: '0', DX: 0, DY: 0, DZ: 0 })
    expect(defaultFields('number')).toEqual({ NUM: 0 })
    expect(defaultFields('on_key_down')).toEqual({ KEY: 'Space' })
  })
})
