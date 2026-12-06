import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

// 蓝图积木的单元测试跑在 node 环境：文档模型、存储门面和积木定义都不需要真实 DOM。
// Blockly 的 headless Workspace 足以验证积木注册与 JSON 序列化往返。
//
// blockly 的 "./core" 在 Node 条件下会解析到 core-node.js（CommonJS + jsdom），
// 命名导出不可用；这里显式指到 ESM 入口，与 vite 构建使用同一份代码。
const blocklyEntry = (path: string) => fileURLToPath(new URL(`./node_modules/blockly/${path}`, import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      'blockly/core': blocklyEntry('blockly.mjs'),
      'blockly/blocks': blocklyEntry('blocks.mjs'),
      'blockly/msg/zh-hans': blocklyEntry('msg/zh-hans.mjs'),
    },
  },
  test: {
    // happy-dom 提供 Blockly 载入影子积木时需要的 DOM，同时兼容 Node 20。
    environment: 'happy-dom',
    include: ['src/**/*.test.ts'],
  },
})
