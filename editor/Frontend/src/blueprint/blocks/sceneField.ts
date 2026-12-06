import * as Blockly from 'blockly/core'
import type { ActorOption } from '../types'

/**
 * 场景内动态对象（actor / 相机）的下拉字段。
 *
 * 选项在打开下拉菜单时按当前场景重新生成，所以新建对象不需要重建积木。
 * 保存的 ID 在当前场景里找不到时保留 `#id` 文本，不能丢值或丢连接。
 */
export type SceneSourceKind = 'actor' | 'camera'

const sources: Record<SceneSourceKind, () => ActorOption[]> = {
  actor: () => [],
  camera: () => [],
}

export function setSceneSource(kind: SceneSourceKind, source: () => ActorOption[]): void {
  sources[kind] = source
}

function optionsFor(kind: SceneSourceKind): [string, string][] {
  let entries: ActorOption[] = []
  try {
    entries = sources[kind]()
  } catch {
    entries = []
  }
  if (entries.length === 0) {
    return kind === 'camera'
      ? [['（场景里没有相机）', '0']]
      : [['（先创建对象）', '0']]
  }
  return kind === 'camera'
    ? entries.map((entry) => [`相机 #${entry.id}`, String(entry.id)])
    : entries.map((entry) => [`${entry.name} #${entry.id}`, String(entry.id)])
}

export class SceneDropdownField extends Blockly.FieldDropdown {
  constructor(readonly kind: SceneSourceKind, value?: string) {
    super(() => optionsFor(kind))
    if (typeof value === 'string' && /^\d+$/.test(value)) this.setValue(value)
  }

  protected override doClassValidation_(newValue?: string): string | null {
    if (typeof newValue !== 'string' || !/^\d+$/.test(newValue)) return null
    return newValue
  }

  protected override getText_(): string | null {
    const value = this.getValue() ?? ''
    for (const option of this.getOptions(false)) {
      if (option === 'separator') continue
      if (option[1] === value) return String(option[0])
    }
    return `${this.kind === 'camera' ? '相机 ' : ''}#${value}`
  }
}

/** 对象列表变化后刷新已渲染的字段文本（名字可能改了）。 */
export function refreshSceneFields(workspace: Blockly.Workspace): void {
  for (const block of workspace.getAllBlocks(false)) {
    for (const name of ['ACTOR', 'CAMERA']) {
      const field = block.getField(name)
      if (field instanceof SceneDropdownField) field.forceRerender()
    }
  }
}
