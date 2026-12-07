/** 生成 Python 字面量时用到的格式化。 */

/** 数字：整数不带小数点，小数裁掉浮点噪声。 */
export function pyNumber(value: string | number | undefined | null, fallback = 0): string {
  const numeric = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(numeric)) return formatNumber(fallback)
  return formatNumber(numeric)
}

function formatNumber(value: number): string {
  if (Number.isInteger(value)) return String(value)
  return String(Number(value.toPrecision(15)))
}

/** 字符串字面量。JSON 的转义在 Python 里同样合法，非 ASCII 保留原字符。 */
export function pyString(value: string | number | undefined | null): string {
  const text = value === undefined || value === null ? '' : String(value)
  return JSON.stringify(text)
}

/** 布尔字面量；字段里存的是 "true"/"false" 字符串。 */
export function pyBool(value: string | number | boolean | undefined | null): string {
  if (typeof value === 'boolean') return value ? 'True' : 'False'
  if (typeof value === 'number') return value !== 0 ? 'True' : 'False'
  return String(value ?? '')
    .trim()
    .toLowerCase() === 'true'
    ? 'True'
    : 'False'
}
