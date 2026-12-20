const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'])
const SRC_PATTERN = /^[A-Za-z0-9._/-]+$/

/** Mirrors the Python validator's safe image path rules for the inspector. */
export function isValidImageSrc(value: string): boolean {
  if (value === '') return true
  if (value.includes('\\') || value.startsWith('/') || value.includes(':') || value.includes('//')) {
    return false
  }
  if (!SRC_PATTERN.test(value)) return false
  const parts = value.split('/')
  if (parts.length < 2 || (parts[0] !== 'assets' && parts[0] !== 'ui')) return false
  if (parts.some((part) => part === '' || part === '.' || part === '..')) return false
  const last = parts[parts.length - 1]
  const dot = last.lastIndexOf('.')
  if (dot <= 0) return false
  return IMAGE_EXTENSIONS.has(last.slice(dot + 1).toLowerCase())
}
