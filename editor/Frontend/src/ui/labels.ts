/** 引擎资产状态 → 界面文案；未知状态原样返回，方便排查新增状态。 */
const ASSET_STATE_LABELS: Record<string, string> = {
  queued: '排队中',
  loading: '加载中',
  ready: '已就绪',
  failed: '加载失败',
}

export function assetStateLabel(state: string): string {
  return ASSET_STATE_LABELS[state] ?? state
}

export type ViewMode = 'scene' | 'blueprint' | 'ui'

const VIEW_MODE_LABELS: Record<ViewMode, string> = {
  scene: '场景',
  blueprint: '蓝图',
  ui: '界面',
}

export function viewModeLabel(mode: ViewMode): string {
  return VIEW_MODE_LABELS[mode]
}
