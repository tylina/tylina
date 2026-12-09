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
- Document 已有真实 caret/selection、placeholder、draft compile、history、IME input bridge、source lens、
  generated-content semantic mapping 与结构复制候选基础；
- Source/Lens 已接真实 Tinymist LSP、TextMate syntax 与 semantic tokens；
- Draft、recent、workspace file tree、main/active file、Template Gallery 与第一版持久化已经存在；
- 快速 PDF 与 Tinymist-backed Export Tool 已接入，Draft 使用真实持久化路径导出；
- Export Tool 已用单一 PPTX 入口提供 Visual 与 Experimental Editable 两种模式；
  选择 PPTX 时默认 Editable；Web 下载菜单和 Electron 原生文件菜单
  在全部真实编译页均为横向时提供直接 Editable PPTX 导出，
  入口由 last-successful page metadata 控制，竖向、空白和混合方向文档不显示；
  前者使用真实 PNG page，后者从 compiled frame 保守提取普通文本、simple inline math、
  独立图片、source-backed 实色矩形、URL 与可解析的页内 link；
  paragraph Tag 与仍保留的 compiler line frame
  共同提供可证明的 line ownership、完整横向范围和 alignment；
  同页、同样式、没有显式分行或 inline layout 的普通段落使用 native PowerPoint reflow/justify，
  可证明属于同段且 line box 一致的显式物理分行在一个固定文本框内使用 soft break，
  block raw 由真实 `RawElem`／`RawLine` Tag 合成保留高亮和空行的可复制文本框，
  simple equation runs 由真实 `EquationElem` Tag 合成并保留 compiler baseline；
  RTL run 写入 base direction，但不进入尚未证明 bidi 顺序的多 run merge；
  其它内容保留独立 compiler line、isolated object 或 residual vector；
  不生成逐词 fragment，也不使用 SVG、baseline／间距规则合并 table cell；
  typ2pptx portable core 在 Web/Electron/Node 共用 DrawingML、OOXML 与 SVG paint-order conversion，
  editable run 保留 compiler-selected font family、bold 与 italic，并显式写入 East Asian typeface，
  但不伪装支持字体嵌入或绕过编译器的导出末端字体替换；
  compiled frame 的提取对象和 residual SVG segment 也保留交错绘制顺序；
  SVG filter（包括 drop shadow）与 line marker 保留 residual，以避免原生 effect/arrow 的近似误差；
  blend-dependent artwork 保留完整 backdrop，跨 compiler paint layer 的 blend 使用 Visual 导出；
  其余内容保留有独立兼容 PNG 的 residual SVG layer，两者均保留 provider-backed speaker notes；
- Import Content 已在 Worker 中接入 PDF text layer、显式本机扫描页 OCR
  与 DOCX/PPTX/XLSX semantic extraction；
  OCR 使用随应用提供的固定 worker/WASM/中英日模型、资源预算、进度、置信度和 provenance，
  普通 PDF 不自动承担 OCR 开销；导入显示内容统计和遗漏警告，
  source snapshot 由导入 owner 在一次调用内固定；
- Agent、Web、Electron 与独立 Node SDK 已共用 `document.import`：
  调用方提供 workspace binary 与新的 `.md` destination，宿主固定同一次 source snapshot，
  提取 conservative Markdown，再通过 canonical file transaction 创建结果；
  扫描页默认先返回 `ocr-required`，
  只有明确选择本机 OCR 语言或接受不完整结果才写入；
  Agent 不读取或回传内部文件版本，也不依赖 Python；
  npm tarball 与 packaged macOS 已分别通过真实文本 PDF 和英文扫描 PDF 验收；
- stable 官网 manifest、后台静默检查、About 手动检查、更新摘要、官网下载
  和精确版本跳过已接入；
  当前协议不下载或执行更新 artifact；
- 独立 Agent/Terminal dock、ACP sessions、Settings、内置 Skills、Tylina MCP
  workspace/结构化 diagnostics/provider-backed outline 与 targets/官方 templates 列表/
  exact-version template inspection/当前 workspace 冲突安全物化/
  metadata-only page summary/有界 overview/单页 PNG、
  可组合 Typst core/validation/视觉复核 workflow、按需领域 references、创作与审阅入口、
  可移除 selection/Nodes draft context、
  History/Visual Diff 审阅、Git commit/pull 排版差异、provider-backed 段落历史、
  DOI/arXiv Citation Manager、Agent interaction 与 Source Lens lifecycle benchmark 已接入；
- 生产代码与测试已按 document/editor/source-lens/source-editor/workspace/templates 等域拆分。
- Slides Mode 已有真实 physical-page 单页画布、Outline 内的惰性 thumbnail filmstrip、
  logical slide/subslide/physical page 三层 metadata 分组、compile-validated page actions、
  provider-backed drag reorder、active page identity 保留、独立 natural-overflow 标识与新增动画步骤、
  Undo 与唯一 owner 下的 Touying speaker-note 编辑、compiled Heading section 分隔、
  完整 filmstrip 键盘操作、按 mode 保存的大纲/缩略图偏好、
  Document 独立居中 page reveal、provider `entryCaret` 与 action capability，
  以及预取并由 LSP 候选、Typst AST 与真实编译共同证明的 custom constructor 菜单。

这些只是基础，不代表相应用户流程已经完整。容易回归的边界写在 `architecture.md` 与 `document-editing-model.md`，完成历史由 git 和测试承担。

## 推进方式

路线按当前优先级与可验收里程碑组织，不按 Phase 瀑布打卡，也不要求所有方向强行并行。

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

- 补齐真实 workspace autosave 的冲突、失败与权限路径；
- 把 rename 与 binary resource 纳入统一 undo 和 durability transaction；
- 保持 file/resource mutation 后的 Monaco、LSP、sidecar、main/active file identity；
- 完成 source rename cache invalidation、依赖更新与 no-main workspace；
- 重启、项目切换和异常退出恢复矩阵。

### 3. 大文档增量性能

继续对齐 Tinymist preview 与 typst.ts:

- 分离 compile、artifact、IPC、SVG merge、DOM patch 与 mapping query 耗时；
- 根据已有 p50/p95 和 trace 决定 SVG page cache、worker render queue、idle prefetch 与 cleanup；
- 多页滚动和 offscreen 页面完整性；
- 补齐所有 editing surfaces 的 single-flight latest queue；
- 对 packaged sidecar、系统字体、package cache 与开发 profile 做可重复比较。

性能优化以输入完整性和视觉正确性为前提，不用 canvas/raster、禁用输入或旧兼容 renderer 换取数字。

### 4. Invisible Parts 与 Lens 完整性

- 用真实窗口完成 Preamble Area 的长内容、Split、IME、LSP、local undo/redo、成功 finish、
  失败回退与边界重分类验收；
- 文件中段、页间与 suffix invisible source 保持统一 Lens lifecycle；
- Lens 自适应布局、四边独立缩放、焦点、LSP、错误和 rendered/source 同步；
- 方向键/点击离开后继续进入正确 Document target。

### 5. Split 与语言工具

- 补齐 Source/Document active range、scroll、errors 与跨文件同步的剩余路径；
- diagnostics、completion、hover、rename、formatting、code action 等真实项目质量；
- inlay hints 稳定刷新与用户偏好。

## 复杂结构与包

所有 package 都按同一通用层级验收:

1. 能真实编译和渲染；
2. 能得到 provider-backed target；
3. 能看见 selection/active range；
4. 能通过 direct text、lens 或 Split 修改并 undo；
5. 再考虑通用 inline controls 或专用 builder。

优先 fixture: table/figure/raw、CeTZ、Fletcher、Lilaq、Theorion/showybox、Touying。
不能因为一个 literal 能 lens edit 就宣称整个 package 支持完成。

Citation Manager 已作为独立科研写作工具采纳。
Hilbert 风格 matrix/plot/diagram builder 仍属于第 5 层的后置工具。
它们必须输出清楚可维护的 Typst source，
并通过统一 WorkspaceEdit/Monaco undo service 与 resources 和 errors 集成。
其它能力的具体未完成项只保留在 `todos.md`，Document 行为验收以 `document-editing-model.md` 为准。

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
- 已确认的 package/resource 工具有克制入口。

### M5: Product Release

退出条件:

- 安装、更新、崩溃恢复与数据迁移策略；
- export、settings、shortcut 与 accessibility；
- macOS/Windows/Linux 字体、IME、path 和 packaging 验证；
- 性能、可靠性和真实项目回归语料稳定。

## 产品工具候选

尚未承诺的工具方向，以及已落地基础版仍需决定的后续范围，集中记录在 `product-decisions.md`。其中的“待决定”“实验”或“后置”都不是 roadmap 承诺。

只有用户确认范围，并证明它能融入 document-first 体验、产生可维护 Typst source、且有明确用户价值时，才把对应纵向切片写入本文件和 `todos.md`。

## 决策规则

- 语义不确定时先查 Typst/Tinymist，不在前端猜；
- 性能不确定时先量化 compile/render/IPC/DOM，不凭体感归因；
- UX 不确定时先做真实纵向切片和截图，不固定未经验证的像素协议；
- 参考产品的功能先理解用户问题，再决定是否适合 Tylina；
- 计划变化时重写对应段落，不追加“后来又……”的历史说明。
