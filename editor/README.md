# Corona Engine Editor

`editor` 是嵌入引擎进程的编辑器 UI 工程。本仓库只负责前端，**引擎侧的改动一律走引擎仓库**：
这样编辑器的开发者改不到引擎内核、渲染器或 SDK。

> **旧前端已整体删除**（Vue 页面、JS、构建配置），正在按新约定重建。
> Python 运行时源码在引擎仓库 `CoronaEngine/embedded_python/`，不在这里。

## 新前端的契约

唯一入口是引擎注入的 `window.coronaNative`（33 个场景方法，同步调用，异常用 `try/catch`）。
权威文档在引擎仓库：

- `CoronaEngine/docs/cef-dynamic-bridge.md` —— 方法表、参数 JSON 约定、错误与线程模型；
- `CoronaEngine/docs/frontend-redesign-contract.md` —— 目录约定、加载约束、建议的骨架。

## 目录职责

| 目录 | 职责 |
|---|---|
| `Frontend` | 新前端：页面、状态层、`coronaNative` 封装（待重建） |
| `assets` / `media` / `models` | 共享资源（媒体、示例模型） |
| `CoronaEditor.ini` | 编辑器默认配置 |

## 入口文档

- [ARCHITECTURE.md](ARCHITECTURE.md)：层次与依赖方向。
- [API_OWNERSHIP.md](API_OWNERSHIP.md)：公共业务语义的 owner 和调用规则。
- [config/BOUNDARY.md](config/BOUNDARY.md)、`runtime/BOUNDARY.md`、`script_runtime/BOUNDARY.md`、
  `plugins/BOUNDARY.md`：各模块边界说明（对应实现位于引擎仓库 `embedded_python/`）。