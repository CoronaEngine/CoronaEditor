import * as Blockly from 'blockly/core'

/** 蓝图画布的深色主题，和编辑器面板配色保持一致。 */
export function defineBlueprintTheme(): Blockly.Theme {
  return Blockly.Theme.defineTheme('corona-blueprint', {
    name: 'corona-blueprint',
    base: Blockly.Themes.Zelos,
    // 事件积木没有上一个连接，开启后渲染成帽子块。
    startHats: true,
    componentStyles: {
      workspaceBackgroundColour: '#1e2126',
      toolboxBackgroundColour: '#23262b',
      toolboxForegroundColour: '#d7dae0',
      flyoutBackgroundColour: '#1b1d21',
      flyoutForegroundColour: '#d7dae0',
      flyoutOpacity: 1,
      scrollbarColour: '#3b4048',
      scrollbarOpacity: 0.8,
      insertionMarkerColour: '#4c8dff',
      insertionMarkerOpacity: 0.4,
      markerColour: '#4c8dff',
      cursorColour: '#4c8dff',
      selectedGlowColour: '#4c8dff',
      selectedGlowOpacity: 0.4,
    },
    fontStyle: {
      family: 'system-ui, -apple-system, "Segoe UI", sans-serif',
      size: 12,
    },
  })
}
