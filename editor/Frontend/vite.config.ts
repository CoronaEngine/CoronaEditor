import { pythonCatalog } from './pythonCatalog'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// The page is served from file:// by CEF, so assets must be relative.
export default defineConfig({
  base: './',
  plugins: [vue()],
  define: { __BLUEPRINT_CATALOG__: pythonCatalog('blueprint'), __UI_CATALOG__: pythonCatalog('ui') },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // Vue Flow 单独成块（约 300KB），按需加载。
    chunkSizeWarningLimit: 1000,
  },
})
