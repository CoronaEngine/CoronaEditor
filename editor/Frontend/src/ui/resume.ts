/**
 * 编辑器页面刷新后（Ctrl+R / CEF 重载）引擎里的项目还开着，启动页却回不到编辑态，
 * 再点「打开项目」只会报「A project is already open」。`project.current` 带回项目名与
 * 场景句柄，这里把它折算成「继续当前项目」入口。
 */
export interface ResumeTarget {
  name: string
  scene: number
}

export function resumeTarget(payload: unknown): ResumeTarget | null {
  if (!payload || typeof payload !== 'object') return null
  const record = payload as { name?: unknown; scene?: unknown }
  if (typeof record.scene !== 'number' || !Number.isInteger(record.scene)) return null
  const name =
    typeof record.name === 'string' && record.name.length > 0 ? record.name : '当前项目'
  return { name, scene: record.scene }
}
