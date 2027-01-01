import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// Browser-only preview and tests have no live editor RPC. Ask Python for
// a snapshot at startup. A standalone checkout can still build the RPC UI.
export function pythonCatalog(kind: 'ui' | 'blueprint' | 'test') {
  const script = fileURLToPath(new URL(kind === 'test'
    ? '../../../tests/embedded_python/blueprint_sdk.py'
    : `../../../plugins/python/scripts/${kind}_catalog.py`, import.meta.url))
  if (!existsSync(script)) return 'null'
  return execFileSync(process.env.PYTHON || 'python', ['-X', 'utf8', script], { encoding: 'utf8' })
}
