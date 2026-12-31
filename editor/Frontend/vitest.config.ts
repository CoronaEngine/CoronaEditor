import { pythonCatalog } from './pythonCatalog'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

// 蓝图的单元测试跑在 happy-dom 里：节点图与文档模型都不需要真实布局，
// 组件引用的 Vue Flow 样式与类型也不至于缺 DOM。
export default defineConfig({
  plugins: [vue()],
  define: { __BLUEPRINT_CATALOG__: pythonCatalog('test'), __UI_CATALOG__: pythonCatalog('ui') },
  test: {
    setupFiles: ['./src/blueprint/setupTests.ts'],
    environment: 'happy-dom',
    include: ['src/**/*.test.ts'],
  },
})
