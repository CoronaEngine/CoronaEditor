/**
 * 桥接与信号层抛出的错误形态不统一：有的是 Error，有的是带 message/code 的对象，
 * 还有字符串和数字。界面统一走这里取文案，避免每个组件各写一份。
 */

interface ErrorLike {
  message?: unknown
  code?: unknown
}

function asErrorLike(reason: unknown): ErrorLike | null {
  return typeof reason === 'object' && reason !== null ? (reason as ErrorLike) : null
}

export function describeError(reason: unknown): string {
  if (reason instanceof Error) return reason.message
  const message = asErrorLike(reason)?.message
  if (typeof message === 'string') return message
  return String(reason)
}

/** 有业务 code 时拼成「code：文案」，和运行时 signals.py 的错误约定一致。 */
export function errorText(reason: unknown): string {
  const code = asErrorLike(reason)?.code
  const message = describeError(reason)
  return typeof code === 'string' && code.length > 0 ? `${code}：${message}` : message
}
