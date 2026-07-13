# Tylina 路线图

## 一句话目标

Tylina 要成为“Typst 版本的 Typora”: 用户主要编辑排版后的文档，同时保留 Typst 的完整源码能力、可编程性、多文件与包生态。

## 成功标准

产品成功不是“能预览 Typst”，而是:

- Document 是可信的默认编辑面；
- Source 是唯一 canonical state，但用户不必为普通写作频繁看源码；
- 文本、结构、不可见脚本和复杂包都有自然可达的编辑路径；
- 中文 IME、撤销、慢编译、多页滚动与项目切换稳定；
- 常见编辑在 warm session 中有即时反馈，大文档不会吞输入或白屏；
- Draft、文件和 workspace 可保存、恢复、迁移和删除；
- UI 安静、清楚、像写作工具，不像套着 preview 的 IDE。

## 当前基础

后续工作建立在以下架构事实上，不再重复实现:

- Electron 应用、React renderer、Monaco、main/preload 边界已经存在；
- long-lived Typst/Tinymist sidecar、memory workspace 与真实 source mapping 已接通；
- typst.ts incremental SVG session、分页 DOM 和 stale-result 防护已接入；
- Document 已有真实 caret/selection、placeholder、draft compile、history、IME input bridge 与 source lens 基础；
- Source/Lens 已接真实 Tinymist LSP、TextMate syntax 与 semantic tokens；
- Draft、recent、workspace file tree、main/active file、Template Gallery 与第一版持久化已经存在；
- 快速 PDF 与 Tinymist-backed Export Tool 已接入，Draft 使用真实持久化路径导出；
- 生产代码与测试已按 document/editor/source-lens/source-editor/workspace/templates 等域拆分。

这些只是基础，不代表相应用户流程已经完整。容易回归的边界写在 `architecture.md` 与 `document-editing-model.md`，完成历史由 git 和测试承担。

## 推进方式

路线按能力轨道组织，不按 Phase 瀑布打卡，也不要求所有轨道强行并行。

- 按最自然依赖推进；
- 用最小纵向用户流程暴露 provider、state、render 或 persistence 缺口；
- 根因属于前置层时回到前置层修复；
- 完成一个 fixture 不等于完成一类 UX；
- 新功能不能破坏 Document feedback、IME、Source 自由编辑或增量性能。

## 当前优先级

### 1. Document 写作闭环

先让日常输入和导航持续可靠:

- target invariant 永远成立；
- text、structure、invisible 与 placeholder 分类正确；
- Left/Right/Up/Down 在 nested/multi-content structures 中不循环、不失焦；
- Backspace/Delete、Enter、selection 与 structure boundary 行为完整；
- 空行、连续空格、空 heading/list/term/style 都有真实可见编辑位；
- 中文 IME、快速输入和连续删除在慢编译下不丢操作；
- Lens replacement、preview、commit/cancel 和边界离开稳定。

这条轨道直接决定 Tylina 是否真的是 Document editor，是当前最高优先级。

### 2. 本地文件生命周期

把已经存在的 workspace/Draft/sidebar 变成可信文件产品:

- Save、Save As、`Cmd+S`；
- Draft autosave/recovery、多 Draft 与重命名；
- 真实 workspace 文件 autosave 与冲突/失败处理；
- recent 删除/重命名、no-main workspace、active/main file 恢复；
- resource 增删改名、外部变化与可编辑范围边界；
- 重启、项目切换和异常退出恢复矩阵。

### 3. 大文档增量性能

继续对齐 Tinymist preview 与 typst.ts:

- 分离 compile、artifact、IPC、SVG merge、DOM patch 与 mapping query 耗时；
- SVG page cache、worker render queue、generation guard、idle prefetch 与 cleanup；
- 多页滚动和 offscreen 页面完整性；
- single-flight latest queue 覆盖所有 editing surfaces；
- 小文档与 Touying/Lilaq/Fletcher/论文 fixture 的 p50/p95 benchmark。

性能优化以输入完整性和视觉正确性为前提，不用 canvas/raster、禁用输入或旧兼容 renderer 换取数字。

### 4. Invisible Parts 与 Lens 完整性

- leading Prefix Area 的 provider range、自然 Left/Up 与 Right/Down 跨界、显式快捷键；
- Prefix Area 复用 canonical Monaco/Tinymist、history 与 diagnostics；
- 文件中段、页间与 suffix invisible source 保持统一 Lens lifecycle；
- Lens 自适应布局、焦点、LSP、错误和 rendered/source 同步；
- 方向键/点击离开后继续进入正确 Document target。

### 5. Split 与语言工具

- Source/Document 双向 active range 与 scroll；
- diagnostics、completion、hover、rename、formatting、code action 等真实项目质量；
- inlay hints 稳定刷新与用户偏好；
- exported outline、syntax outline、labels、symbols、fonts、packages、document summary 与 profiling 的 Tylina 化入口。

## 能力轨道

### A. Document Core

目标是普通写作不需要 Split:

- 文本输入、paste、undo/redo、IME；
- heading/list/enum/term；
- strong/emph/inline raw typing attributes；
- visual-line navigation、word movement 与 selection；
- code/raw block surface；
- links、references、labels、math 与 comments；
- table/figure/theorem/container 内文本直编与外层 structure selection。

验收以 `document-editing-model.md` 为准。

### B. Contextual Source Editing

目标是复杂源码仍贴近文档:

- `$`、`#`、`@`、`<label>` automatic lens；
- selection Enter-to-edit；
- short inline 与 multi-line lens；
- leading Prefix Area；
- Lens/Source 共用 Tinymist LSP；
- 跨文件或长范围自然进入 Split。

### C. Workspace 与 Persistence

目标是完整 local-first 文档生命周期:

- Draft/File/Workspace 三类对象；
- active Source 与 main file 分离；
- files/resources/package/font lifecycle；
- autosave、recovery、Save/Save As；
- recents、templates 与 settings；
- 外部文件只读/不可编辑边界；
- file tree、search 与系统 dialog。
- 目录 workspace 的文件树由主进程监听并异步重扫；新增输出（如 PDF）自动出现，内存中尚未保存的 source 优先于磁盘快照。

### D. Compiler、Renderer 与 Provider

目标是即时、稳定、可查询:

- long-lived compiler/world；
- latest-only compile queue；
- real Typst/Tinymist targets；
- incremental vector artifact 与 SVG DOM；
- page cache/worker/prefetch；
- diagnostics、revision/generation 与 last-successful artifact；
- cold/warm benchmark 与 packaged sidecar。

### E. Source、LSP 与工具

目标是 Split 足够强，但不主导默认界面:

- Monaco 多 model/workspace lifecycle；
- Tinymist 全量真实 capability；
- source formatting/lint/find/replace；
- syntax/exported outline、labels、symbols、fonts、packages；
- document summary、profiling 与 resource operations；
- 已接入导出格式的真实项目质量验收，以及 PDFPC/slides/PPTX 后续路线。

### F. 复杂结构与包

所有 package 先走通用层级:

1. 能真实编译和渲染；
2. 能得到 provider-backed target；
3. 能看见 selection/active range；
4. 能通过 direct text、lens 或 Split 修改并 undo；
5. 再考虑通用 inline controls 或专用 builder。

优先 fixture: table/figure/raw、CeTZ、Fletcher、Lilaq、Theorion/showybox、Touying。不能因为一个 literal 能 lens edit 就宣称整个 package 支持完成。

Hilbert 风格 matrix/plot/diagram/citation builder 属于第 5 层的后置工具。它们必须输出清楚可维护的 Typst source，并通过统一 WorkspaceEdit/Monaco undo service 与 resources 和 errors 集成。

## 里程碑

### M1: Reliable Writing Loop

退出条件:

- Document active 永远有反馈；
- 中英文输入、IME、连续输入/删除、paste、undo/redo 不丢；
- 空白/marker/structure navigation 不失焦或循环；
- Lens trigger、selection lens、commit/cancel、owned focus、outside pointer 与 boundary arrow 稳定；
- Document-only 与 Split-right 行为一致；
- 常见回归有状态测试与真实窗口矩阵。

### M2: Local Document Lifecycle

退出条件:

- 多 Draft 可恢复、重命名、删除和保存；
- 单文件与 workspace Save/Save As/autosave 可靠；
- project switch、no-main、main restore 和 active file 正确；
- resource/file operations 不丢内容；
- 重启和保存失败路径有验收。

### M3: Scalable Preview

退出条件:

- warm edit 有可重复 p50/p95；
- 大 fixture 不吞输入、不白屏、不模糊；
- 多页 offscreen/scroll/caret 稳定；
- incremental page/cache/worker 生命周期可测试；
- packaged sidecar 与系统字体/包路径可用。

### M4: Complex Authoring

退出条件:

- Invisible Parts 可发现、可编辑、可离开；
- raw/code、table/figure/theorem 与优先 packages 达到通用 Level 3/4；
- Split 双向同步和跨文件 navigation 可用；
- labels/references/outline/symbol/font/package tools 有克制入口。

### M5: Product Release

退出条件:

- 安装、更新、崩溃恢复与数据迁移策略；
- export、settings、shortcut 与 accessibility；
- macOS/Windows/Linux 字体、IME、path 和 packaging 验证；
- 性能、可靠性和真实项目回归语料稳定。

## Core MVP

Core MVP 必须有:

- Document 默认写作；
- 可靠 text/structure/invisible/placeholder feedback；
- 中文 IME、history、clipboard、navigation 与 selection；
- source lens 与 Split；
- 真实 Tinymist LSP；
- Draft、单文件、workspace、Save/Save As 与 recovery；
- clear incremental SVG、多页与错误恢复；
- table/figure/math/raw 和至少一组复杂 package 通用编辑路径；
- Template Gallery 与基础 export。

Core MVP 不要求:

- 为每个 Typst package 定制编辑器；
- 完整 plot/matrix/diagram visual builder；
- AI 成为核心编辑入口；
- browser-only/WASM 产品版本；
- cloud sync、collaboration 或插件市场。

## 产品工具候选

Symbol、字体、outline、references、Quiver、Slides、PPTX 等未决方向集中记录在 `product-decisions.md`。其中的“待决定”“实验”或“后置”都不是 roadmap 承诺。

只有用户确认范围，并证明它能融入 document-first 体验、产生可维护 Typst source、且有明确用户价值时，才把对应纵向切片写入本文件和 `todos.md`。

## 决策规则

- 语义不确定时先查 Typst/Tinymist，不在前端猜；
- 性能不确定时先量化 compile/render/IPC/DOM，不凭体感归因；
- UX 不确定时先做真实纵向切片和截图，不固定未经验证的像素协议；
- 参考产品的功能先理解用户问题，再决定是否适合 Tylina；
- 计划变化时重写对应段落，不追加“后来又……”的历史说明。
