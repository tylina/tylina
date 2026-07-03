# Tylina Roadmap

本文档是 Tylina 后续 agent 维护的路线图。当前决策: Tylina 先做独立仓库里的 Electron 桌面应用，UI 使用 Web 技术，真实 Typst 智能能力优先通过 Tinymist-style native sidecar 提供。纯 Web/WASM 方案保留为后续实验线，不作为 MVP 主线。

## 目标

Tylina 的目标是做一个 Typora-like Typst 编辑器:

- 默认界面是清爽文档面，不是 IDE。
- 用户尽量在渲染后的文档上点击、输入、选择、复制、删除和局部编辑。
- Typst 源码仍是唯一数据源，所有修改最终落成 source patch 或 resource patch。
- 支持原生 Typst、多文件、数学、脚本、Touying、CeTZ、Fletcher、theorion 等第三方包的通用体验。
- 对未知宏和复杂第三方包，基础能力是能编译、能预览、能定位源码、能打开局部 source lens；专用控件是后置增强。

## 当前技术决策

### 主线: Electron + Native Sidecar

MVP 不押注 Tinymist WASM。原因:

- 上游 `tinymist-web` 已有 WASM LSP 基础，但完整 preview/source sync 能力仍不够稳定。
- Tyraria 证明纯 Web 可行，但依赖 `tinymist-wasm` 分支和较大改动面。
- Tylina 要实现点击渲染文本、显示 caret、局部编辑、selection ladder 和 source lens，这比普通在线 IDE 的 Monaco + preview 更依赖可靠 source/doc 双向定位。

主线架构:

```text
Electron WebView
  -> Tylina Web UI
  -> Provider contract
  -> Native Tinymist sidecar
       - compile
       - diagnostics
       - resolveFrameLoc(page, x, y)
       - resolveDocumentPosition(file, offset)
       - memory files
       - package/cache/font/project access
```

### 实验线: WASM Provider

WASM provider 继续保留接口位置，但不阻塞 MVP:

- 如果 Tinymist WASM preview/source sync 上游化并稳定，再实现浏览器独立版。
- 不为了纯 Web 早期目标先大改 `typst.ts` 或 fork Tinymist。
- 不允许用 SVG 可见文本、DOM 顺序或 `textContent` 匹配来替代真实 source mapping。

## 设计原则

- Document-first: 默认只显示文档和极少 chrome。
- Natural reachability: 用户应该容易猜到如何完成修改。首选点击、输入、选择和局部编辑，而不是要求学习大量快捷键。
- Source-backed: Typst source 是唯一数据源；渲染结果只是交互面、预览面和命中面。
- No fake mapping: source range 必须来自 Typst/Tinymist-aware provider，不能从 SVG 文本反推。
- Clean error handling: 无错误时不显示常驻 diagnostics/status；有错误时保留上一版成功预览，并在相关位置轻量提示。
- Provider isolation: UI 不直接依赖具体后端。Native sidecar、WASM provider、测试 provider 都实现同一 contract。

## 项目结构规划

当前初始化结构:

```text
apps/desktop/      Electron + Vite + React 桌面壳
docs/agents/       agent 维护文档
packages/          后续放 editor/provider/shared 包
crates/            后续放 native sidecar 或 Rust adapter
```

后续建议扩展:

```text
packages/editor/           Document mode、selection、source lens
packages/provider-contract/共享 provider 类型
packages/provider-native/  前端调用 sidecar 的 client
packages/provider-wasm/    后续 WASM 实验 provider
crates/tylina-sidecar/     复用 Tinymist/Typst 的 native provider
```

## 阶段

### Phase 0: Repo 和桌面壳

目标:

- 独立 git repo。
- pnpm workspace。
- Electron + Vite + React 能启动。
- `docs/agents/` 有清晰 roadmap 和 todos。

验收:

- `pnpm install`
- `pnpm typecheck`
- `pnpm build`
- `pnpm dev` 能打开桌面窗口。

### Phase 1: Provider Contract

目标:

- 定义 `DocumentIntelligenceProvider` contract。
- 明确 render generation、source revision、page coordinate、file/range、diagnostics 的数据结构。
- UI 只消费 provider 结果，不猜 source range。

最小接口:

```ts
resolveFrameLoc(input: {
  sourceRevision: number
  renderGeneration: number
  pageNo: number
  x: number
  y: number
}): Promise<SourceHit | null>

resolveDocumentPosition(input: SourceRange): Promise<RenderedPosition[]>
syncMemoryFiles(files: MemoryFile[]): Promise<void>
updateMemoryFiles(files: MemoryFile[]): Promise<void>
removeMemoryFiles(paths: string[]): Promise<void>
getDiagnostics(): Promise<Diagnostic[]>
```

### Phase 2: Native Sidecar Spike

目标:

- 建立 `crates/tylina-sidecar`。
- 先复用 Tinymist/Typst 的 Rust 侧能力，验证 page coordinate -> source range。
- 不先做完整 UI，只做可测试的 JSON-RPC/stdin 或 WebSocket provider。

验收:

- 给定单文件 Typst source，sidecar 能 compile。
- 给定 page/x/y，返回文件路径和 caret/range。
- 编译错误返回 diagnostics，并保留上一版成功 document metadata。

### Phase 3: Renderer 和同步

目标:

- Electron UI 接入真实 Typst 编译/渲染链路。
- 第一版可以由 sidecar 产出 SVG 或由 UI/worker 使用 typst.ts 渲染，但 source mapping 以 sidecar provider 为准。
- 建立 source revision 与 render generation，不允许旧 preview 映射到新坏源码。

验收:

- 修改 source 后重新编译渲染。
- 编译失败保留上一版成功预览。
- 点击旧 preview 时如果 revision 不匹配，返回 stale，不做错误映射。

### Phase 4: Click-to-source 和 Caret

目标:

- 普通文本点击显示 caret。
- caret 位置来自 provider 的 `Span + offset` 等价结果。
- Source/Split 中同步定位。

验收:

- 点击标题、段落、数学公式能返回 source range。
- 不出现 SVG 文本匹配路径。
- Playwright 能验证点击后 caret UI 可见。

### Phase 5: Document Mode 基础输入

目标:

- 普通文本输入、删除、换行、标题、列表、inline math。
- 用户输入先进入 draft，draft 成功编译后才能提交到主 workspace history。

验收:

- 输入 `== Title` 成为二级标题。
- 输入 `- item` 成为列表。
- 输入 `$x$` 进入或提交 inline math。
- draft 编译失败时保留上一版成功预览，不自动切换模式。

### Phase 6: Source Lens 和 Selection Ladder

目标:

- 单击/双击/扩选得到从小到大的 source range candidates。
- 小范围 source lens overlay。
- 大块复杂结构定位到 Source/Split。

验收:

- 扩选有可见边界变化。
- 复制、剪切、粘贴、删除作用于当前 source range。
- source lens 实时尝试编译并更新预览，错误显示在 lens 附近。

### Phase 7: 多文件和包

目标:

- `#import`、`#include`、图片、数据文件。
- `@preview` 包缓存。
- 内存文件同步到 sidecar。

验收:

- CeTZ/Fletcher/theorion/Touying 最小 fixtures 能编译渲染。
- 点击组件能定位源码或打开 source lens。

### Phase 8: 桌面能力

目标:

- 打开/保存本地项目。
- 系统字体和本地资源。
- autosave 和 recovery。
- package cache 持久化。

验收:

- 真实本地 workspace 可反复打开。
- 关闭重开后恢复未提交草稿或提示恢复。

### Phase 9: WASM Provider 复评

目标:

- 复查 Tinymist WASM、Tyraria、typst.ts 的最新状态。
- 如果 Web provider 已稳定，再实现 browser-only 版本。

验收:

- 不牺牲主线桌面体验。
- WASM provider 通过同一 provider contract。

