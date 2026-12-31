import { catalog } from './catalog'

/** Mirrors the Python validator's safe image path rules for the inspector. */
export function isValidImageSrc(value: string): boolean {
  const { pattern, extensions, roots } = catalog.value.image
  if (value === '') return true
  if (value.includes('\\') || value.startsWith('/') || value.includes(':') || value.includes('//')) {
    return false
  }
  if (!new RegExp(pattern).test(value)) return false
  const parts = value.split('/')
  if (parts.length < 2 || !roots.includes(parts[0])) return false
  if (parts.some((part) => part === '' || part === '.' || part === '..')) return false
  const last = parts[parts.length - 1]
  const dot = last.lastIndexOf('.')
  if (dot <= 0) return false
  return extensions.includes(last.slice(dot + 1).toLowerCase())
}
