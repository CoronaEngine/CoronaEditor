/**
 * 节点内部编辑（下拉、内联输入）→ 画布的变更通知。
 *
 * 节点组件由 Vue Flow 的插槽渲染，层级上不一定经过画布组件，用模块级监听器
 * 比 provide/inject 更确定；同一时间只有一个蓝图画布挂载。
 */
type Listener = () => void

let listener: Listener | null = null

export function setGraphEditListener(next: Listener | null): void {
  listener = next
}

export function notifyGraphEdited(): void {
  listener?.()
}
