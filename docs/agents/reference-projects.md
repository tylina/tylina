# Tylina Reference Projects

本文档记录当前参考项目结论，避免后续 agent 重新踩同样的坑。

## Tinymist

用途:

- native sidecar 主参考。
- click-to-source、source-to-preview、diagnostics、多文件、memory files、package/cache 都应优先参考 Tinymist。

关键结论:

- Tinymist preview 点击不是 SVG 文本匹配，而是前端发送 page coordinate，后端在 compiled frame 上做 `jump_from_click` 等价查询。
- `syncMemoryFiles`、`updateMemoryFiles`、`removeMemoryFiles` 是 Tylina 多文件 draft 同步的重要参考。
- 当前主线优先复用 Rust/native 能力，不等 WASM preview 完全成熟。

## Tyraria

用途:

- 证明纯 Web Typst IDE 可行。
- 参考 browser virtual FS、Tinymist WASM、typst.ts renderer、package downloader 的组合。

边界:

- Tyraria 是 typst.app-like 在线 IDE，不是 Typora-like document editor。
- 它依赖 `tinymist-wasm` 分支，不应假设上游 main 的 WASM 能力已经完整满足 Tylina。
- Tyraria 许可证是 GPL-3.0-only。Tylina 可以学习架构，不能直接搬实现代码，除非 Tylina 明确接受 GPL 约束。

## typst.ts

用途:

- 后续仍可作为前端 SVG renderer 或 browser/WASM 实验 provider 的参考。

边界:

- 不把 typst.ts 改成 Tylina 专用后端。
- 如果未来需要 `resolve_frame_loc` 类 API，先在 Tylina provider contract 和 sidecar 中验证需求，再决定是否向上游提最小改动。

## Typesetter

用途:

- 参考写作产品的 local-first 取向和 click-to-jump 规则。

关键规则:

- 如果当前 source 编译失败，旧 preview 不能继续映射到新 source。Tylina 必须用 render generation/source revision 防止 stale mapping。

