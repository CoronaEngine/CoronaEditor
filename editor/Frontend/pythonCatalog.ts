import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// Browser-only preview and tests have no live editor RPC. Ask Python for
// a snapshot at startup. A standalone checkout can still build the RPC UI.
export function pythonCatalog(kind: 'ui' | 'blueprint' | 'test') {
  const python = process.env.PYTHON || 'python'
  if (kind === 'test') {
    const fixture = fileURLToPath(new URL('../../../tests/embedded_python/blueprint_sdk.py', import.meta.url))
    if (!existsSync(fixture)) return 'null'
    return execFileSync(python, ['-X', 'utf8', fixture], { encoding: 'utf8' })
  }
  const root = new URL('../../../plugins/python/scripts/', import.meta.url)
  if (!existsSync(new URL(`${kind}/catalog.py`, root))) return 'null'
  return execFileSync(python, ['-X', 'utf8', '-m', `${kind}.catalog`], { cwd: root, encoding: 'utf8' })
}
