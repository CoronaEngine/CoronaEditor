const ID_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz'

/** `bp-<base36 时间戳>-<6 位随机>` 这类稳定 ID；前缀用于区分文档、节点与连线。 */
export function createId(prefix: string, now: number = Date.now(), random: () => number = Math.random): string {
  let tail = ''
  for (let index = 0; index < 6; index += 1) {
    tail += ID_ALPHABET[Math.floor(random() * ID_ALPHABET.length) % ID_ALPHABET.length]
  }
  return `${prefix}-${now.toString(36)}-${tail}`
}
