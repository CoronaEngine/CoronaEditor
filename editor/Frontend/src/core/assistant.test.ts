import { describe, expect, it } from 'vitest'
import { address, assist, builtin, diagnosticHint, historyAnswer } from './assistant'
import type { EditorContext } from './context'

const state: EditorContext = {
  sceneId: 1, projectOpen: true, projectEpoch: 1, mode: 'scene', playing: false, panel: 'actor', dirty: false,
  actor: { id: 4, guid: 'a', name: 'Box', position: [2, 0, 0], visible: true },
  camera: null, blueprint: null, ui: null, error: null,
}
describe('shared EDU and agent assistant', () => {
  it('routes mentions explicitly and refuses unknown contacts', () => {
    expect(address('@作者 检查蓝图', builtin, [builtin, '作者'])).toEqual({ agent: '作者', text: '检查蓝图' })
    expect(() => address('@unknown 执行', builtin, [builtin])).toThrow()
    expect(() => address('@作者', builtin, ['作者'])).toThrow()
  })
  it('prepares proposals with expected values, without modifying editor objects', () => {
    expect(assist('位置 X=-1.5', state, '', '').command).toMatchObject({ guid: 'a', expected: 2, value: -1.5 })
    expect(state.actor?.position?.[0]).toBe(2)
    expect(assist('隐藏', state, '', '').command).toMatchObject({ property: 'visible', expected: true, value: false })
    expect(assist('改名 Box2', state, '', '').command).toMatchObject({ property: 'name', expected: 'Box' })
    expect(assist('位置 X=1', { ...state, actor: null }, '', '').command).toBeUndefined()
  })
  it('anchors diagnostics and handles text and name edits', () => {
    const blueprint = { documentId: 'doc', name: 'logic', nodeIds: ['a'],
      diagnostics: [{ nodeId: 'a', message: 'type mismatch', severity: 'error' as const }] }
    const scene = { ...state, actor: null, blueprint }
    expect(assist('诊断错误', scene, '', '').answer).toContain('节点 a')
    expect(diagnosticHint('type mismatch')).toContain('端口')
    expect(assist('改名 Test', scene, '', '').command).toMatchObject({ kind: 'blueprint.rename', expected: 'logic' })
    const ui = { screenId: 'hud', screenName: '', widgetId: 't', widgetName: '', text: 'play' }
    expect(assist('修改文本 启动', { ...state, ui }, '', '').command).toMatchObject({ kind: 'ui.text', expected: 'play' })
  })
  it('filters history by actor without exposing payloads', () => {
    const answer = historyAnswer([{ domain: 'scene', action: 'agent.property', target: { documentId: 1, objectId: 4 },
      timestamp: 0, id: 'test', status: 'success', source: 'external-agent', agentId: 'QA', after: 'secret' }], 4)
    expect(answer).toContain('QA')
    expect(answer).not.toContain('secret')
  })
})
