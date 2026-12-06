import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import { cpSync, createReadStream, existsSync, statSync } from 'node:fs'
import { dirname, extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = dirname(fileURLToPath(import.meta.url))

// The page is served from file:// by CEF, so assets must be relative.
export default defineConfig({
  base: './',
  plugins: [vue(), blocklyMedia()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // Blockly 单独成块（约 800KB），按需加载，不再提示体积警告。
    chunkSizeWarningLimit: 1000,
  },
})

/**
 * Blockly 的垃圾桶、缩放按钮和滚动条图标从 `media/` 目录按相对路径取。
 * 运行时页面是 file://，不能直接从 node_modules 取：构建时复制进 dist，
 * 开发服务器下用一段中间件临时提供同一批文件。
 */
function blocklyMedia(): Plugin {
  const mediaRoot = resolve(projectRoot, 'node_modules/blockly/media')
  const urlPrefix = '/blockly/media/'
  let outDir = resolve(projectRoot, 'dist')

  return {
    name: 'corona-blockly-media',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = (req.url ?? '').split('?')[0]
        if (!pathname.startsWith(urlPrefix)) return next()
        const file = resolve(mediaRoot, pathname.slice(urlPrefix.length))
        if (!file.startsWith(mediaRoot + sep) || !existsSync(file) || !statSync(file).isFile()) {
          return next()
        }
        res.setHeader('Content-Type', contentType(file))
        createReadStream(file).pipe(res)
      })
    },
    closeBundle() {
      if (!existsSync(mediaRoot)) {
        this.warn(`[corona-blockly-media] missing ${mediaRoot}; canvas icons will be unavailable`)
        return
      }
      cpSync(mediaRoot, resolve(outDir, 'blockly/media'), { recursive: true })
    },
  }
}

function contentType(file: string): string {
  switch (extname(file).toLowerCase()) {
    case '.svg':
      return 'image/svg+xml'
    case '.png':
      return 'image/png'
    case '.gif':
      return 'image/gif'
    case '.mp3':
      return 'audio/mpeg'
    case '.cur':
      return 'image/x-icon'
    default:
      return 'application/octet-stream'
  }
}
