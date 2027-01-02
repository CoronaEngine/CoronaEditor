import type { ActorCommand, DocumentCommand, AgentTask } from './agentTasks'
import type { EditorContext } from './context'
import type { RecordedEdit } from './operations'

export const modelAgent = 'Corona.AI'
export const builtin = '教学助手'
export interface Message {
  id: string
  agent: string
  text: string
  role: 'user' | 'assistant'
  time: number
  status?: 'pending' | 'cancelled' | 'done' | 'failed'
  replyTo?: string
}
export interface ModelConfig {
  model: string
  host: string
  endpoint: string
  keySource: 'none' | 'env' | 'saved' | 'session'
  persistentKey: boolean
  saved: boolean
  error?: string
}
export interface Conversation {
  revision: number
  agents: string[]
  mcp: boolean
  presence: Record<string, 'online' | 'waiting'>
  messages: Message[]
  summary: Record<string, { through: string; text: string }>
  modelConfig?: ModelConfig
  running?: { id: string; tool: 'selection' | 'history' | 'lesson' | null } | null
  suggestion?: { message: string; task: AgentTask } | null
  key?: string
}

export function address(input: string, selected: string, agents: string[]) {
  const match = /^@([^\s]+)(?:\s+|$)/u.exec(input.trim())
  const agent = match?.[1] ?? selected
  if (!agents.includes(agent)) throw Error('请先添加 @' + agent)
  const text = input.trim().slice(match?.[0].length ?? 0).trim()
  if (!text) throw Error('请输入问题或任务')
  return { agent, text }
}

export function diagnosticHint(message: string) {
  if (/循环|环路|cycle|recurs/i.test(message)) return '检查反馈连线，断开回到上游节点的边，再单独运行这段逻辑。'
  if (/类型|type|端口|pin/i.test(message)) return '对照两端的端口类型，先断开不匹配的连线，确认数据类型后重新连接。'
  if (/变量|variable|引用|not found|不存在|missing/i.test(message)) return '检查引用目标是否被重命名或删除，重新选择有效的变量或对象。'
  if (/输入|连线|connect|未连接/i.test(message)) return '检查执行入口和必填输入，补齐缺失的连接后重新检查。'
  return '从报错节点向上游检查输入与执行顺序，保存并重新运行，先处理最早的一条错误。'
}

export function historyAnswer(rows: RecordedEdit[], actorId?: number) {
  const matches = rows.filter(r => (actorId === undefined || r.domain === 'scene' && r.target.objectId === actorId)
    && !/^(edit\.|client\.|assistant\.)/.test(r.action)).slice(-6).reverse()
  if (!matches.length) return '最近的存档记录中没有找到相关操作。'
  return matches.map(r => {
    const source = r.agentId || (r.source === 'external-agent' ? r.clientId || '外部 Agent' :
      r.source === 'builtin-ai' ? builtin : r.userId || '本人')
    return [new Date(r.timestamp).toLocaleString(), source, r.action, r.target.objectId ?? r.target.documentId,
      r.target.property, r.status].filter(v => v != null).join(' · ')
  }).join('\n')
}

export function assist(text: string, ctx: EditorContext, hint: string, fault: string):
  { answer: string; command?: ActorCommand | DocumentCommand } {
  const actor = ctx.actor
  const move = /^(?:设置|修改|移动)?\s*(?:位置)?\s*([xyz])\s*(?:设为|改为|到|=|为)?\s*(-?\d+(?:\.\d+)?)$/i.exec(text)
  const rename = /^(?:重命名|改名|修改文本)(?:为)?\s+(.{1,128})$/u.exec(text)
  const preview = '我已准备好修改建议。点击「预览修改」核对新旧值，确认后才会应用。'
  if (move && actor?.position) {
    const axis = 'xyz'.indexOf(move[1].toLowerCase()) as 0 | 1 | 2
    return { answer: preview, command: { kind: 'actor.set', actor: actor.id, guid: actor.guid,
      property: `transform.position.${axis}`, expected: actor.position[axis], value: Number(move[2]) } }
  }
  if (rename) {
    const value = rename[1].trim()
    if (text.startsWith('修改文本')) {
      const ui = ctx.ui
      if (ui?.widgetId && ui.text !== undefined) return { answer: preview, command: {
        kind: 'ui.text', screenId: ui.screenId, widgetId: ui.widgetId, expected: ui.text, value } }
      return { answer: '请在界面编辑器中选中可编辑文本的控件。' }
    }
    if (ctx.blueprint) return { answer: preview, command: { kind: 'blueprint.rename',
      id: ctx.blueprint.documentId, expected: ctx.blueprint.name, value } }
    if (actor) return { answer: preview, command: { kind: 'actor.set', actor: actor.id, guid: actor.guid,
      property: 'name', expected: actor.name, value } }
    return { answer: '请先选中物体或打开一张蓝图。' }
  }
  if (move || /^(隐藏|显示)(物体)?$/.test(text)) {
    if (!move && actor && typeof actor.visible === 'boolean') return { answer: preview, command: {
      kind: 'actor.set', actor: actor.id, guid: actor.guid, property: 'visible',
      expected: actor.visible, value: text.startsWith('显示') } }
    return { answer: '请先在场景层级中选中一个物体。' }
  }
  if (/报错|诊断|错误|运行失败|分析/.test(text)) {
    const diagnostic = ctx.blueprint?.diagnostics.find(d => d.severity === 'error') ?? ctx.blueprint?.diagnostics[0]
    const issue = diagnostic?.message || fault
    return { answer: issue ? [diagnostic?.nodeId && '节点 ' + diagnostic.nodeId, issue, diagnosticHint(issue)]
      .filter(Boolean).join('\n') : '尚未收到错误。请先打开蓝图，执行检查或运行游戏。' }
  }
  if (/撤销|撤回/.test(text)) return { answer: '场景中按 Ctrl+Z 撤销本地编辑。外部文档事务可从底部的撤销按钮恢复。' }
  if (/打包|导出/.test(text)) return { answer: '打开顶部「打包」，选择游戏或资产。游戏需要先安装 Player Runtime。操作日志可单独导出。' }
  if (/任务|教学|下一步|提示|怎么做/.test(text)) return { answer: hint }
  return { answer: (actor ? '当前选中「' + actor.name + '」。' : '') +
    '离线助手支持「下一步」「谁修改了」「诊断错误」「位置 X=1」「隐藏」「改名 新名称」「修改文本 开始」。如需自由对话，请选择 Corona.AI 或配对 MCP Agent。' }
}
