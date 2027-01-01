# Corona Engine Editor

`editor` 是嵌入引擎进程的编辑器 UI 工程。本仓库只负责前端，**引擎侧的改动一律走引擎仓库**：
这样编辑器的开发者改不到引擎内核、渲染器或 SDK。

> **旧前端已整体删除**（Vue 页面、JS、构建配置），正在按新约定重建。
> Python 运行时源码在引擎仓库 `CoronaEngine/plugins/python/scripts/`，不在这里。

## 新前端的契约

唯一入口是引擎注入的 `window.coronaNative`（33 个场景方法，同步调用，异常用 `try/catch`）。
权威文档在引擎仓库：

- `CoronaEngine/docs/cef-dynamic-bridge.md` —— 方法表、参数 JSON 约定、错误与线程模型；
- `CoronaEngine/docs/frontend-redesign-contract.md` —— 目录约定、加载约束、建议的骨架。

## 目录职责

| 目录 | 职责 |
|---|---|
| `Frontend` | 新前端：页面、状态层、`coronaNative` 封装 |

旧前端的配置、边界文档和插件模板已随旧前端一起删除；运行时实现位于引擎仓库 `plugins/python/scripts/`。

## 入口文档

- `CoronaEngine/docs/cef-dynamic-bridge.md`：桥接方法、参数约定、错误与线程模型。
- `CoronaEngine/docs/frontend-redesign-contract.md`：目录约定与加载约束。