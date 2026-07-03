# Tylina Todos

这是给后续 agent 使用的中文执行队列。长期方向看 `roadmap.md`；这里保持短、当前、可验证。

## 执行纪律

- [ ] 默认使用 `pnpm`，不要引入 yarn lockfile 或 npm lockfile。
- [ ] 默认只修改当前 `tylina` repo；不要回头改 `typst.ts/packages/**`，除非先有明确设计和测试复现。
- [ ] 真实编辑能力必须走 provider，不允许 SVG `textContent` / 可见文本匹配源码。
- [ ] 做行为功能时先写失败测试，再写实现。
- [ ] 完成前至少运行相关 `pnpm typecheck` / `pnpm build` / 测试命令。

## 当前队列

- [x] 初始化独立 git repo。
- [x] 安装并使用 `pnpm`。
- [x] 建立 pnpm workspace。
- [x] 初始化 Electron + Vite + React 桌面应用。
- [x] 添加 `docs/agents/roadmap.md`。
- [x] 添加 `docs/agents/todos.md`。
- [x] 运行 `pnpm install`。
- [x] 运行 `pnpm typecheck`。
- [x] 运行 `pnpm build`。
- [x] 启动 `pnpm dev` 做桌面窗口 smoke，并手动停止进程。
- [ ] 建立 `packages/provider-contract`，定义 provider 类型。
- [ ] 建立 `crates/tylina-sidecar` 最小 Rust binary。
- [ ] 选择 sidecar 通信协议: stdio JSON-RPC 优先，WebSocket 作为调试备选。
- [ ] 用单文件 Typst fixture 验证 sidecar compile。
- [ ] 用 page/x/y fixture 验证真实 click-to-source。

## 近期技术问题

- [ ] sidecar 是直接依赖 Tinymist crates，还是先以 Tinymist binary/LSP 子进程形式集成。
- [ ] 第一版 sidecar 返回 byte offset 还是 line/column，建议两者都返回。
- [ ] SVG 渲染第一版由 sidecar 产出，还是 renderer 留在前端 typst.ts。
- [ ] Electron 选择长期保留还是后续切 Tauri，需要等 sidecar 和打包体验验证后再决定。
- [ ] Source editor 第一版用 textarea、CodeMirror 还是 Monaco；Document mode 优先，不要过早引入 IDE 感。
