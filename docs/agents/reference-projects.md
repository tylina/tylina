# Tylina Reference Projects

本文档记录 Tylina 当前应该参考哪些项目，以及每个项目只参考哪一层。目标是多理解 Tinymist/Typst 的真实机制，同时避免把别人的 UI 或不适合的架构搬进来。

## local 目录总览

`local/` 是当前仓库下的本地参考区，已被 `.gitignore` 忽略。不要把这些仓库或大语料直接提交进 Tylina。

当前主要内容:

- `local/tinymist`: 最重要参考，重点看 preview/source sync、diagnostics、memory files、LSP/provider 分层。
- `local/typst`: 语义基准，重点看 `jump_from_click`、`jump_from_cursor`、span 和 syntax。
- `local/typst.ts`: typst.ts 仓库整体、旧 Tylina Web 原型和 compiler/renderer 参考。
- `local/github/compiled`: 后续 fixtures 候选主入口。
- `local/github/compiled-typst/generated`: 更小、更清楚的 generated fixture 候选入口，已按 native、cetz、fletcher、touying 等分类。
- `local/github`: 大型原始语料，只在 `compiled` 不够时再查。
- `local/typesetter`: local-first 写作产品和 click-to-jump 参考。
- `local/monaco-editor`: Source/Split 左侧源码编辑器候选和 Monaco LSP bridge 参考。
- `local/tyraria`: 纯 Web Typst IDE 可行性参考，不作为 MVP 主线。
- `local/TyX`、`local/mathlive`、`local/lexical`、`local/tex2typst`: 局部编辑、数学输入、selection/history、LaTeX 粘贴参考。
- `local/editor/wangEditor`、`local/editor/prosemirror-view`、`local/editor/tiptap`、`local/editor/slate`、`local/editor/quill`: 富文本编辑器的 IME、composition、selection、transaction 和插件/扩展架构参考；只学事件流和工程边界，不让它们接管 Typst canonical model。
- `local/tauri`、`local/mantine`、`local/tabler-icons`、`local/vite`: 后置或暂不引用，只在明确需要桌面壳/UI/icon/build 细节时再看。

## Codex 会话 019f25f8

位置: `/Users/orangex4/.codex/sessions/2026/07/03/rollout-2026-07-03T11-14-28-019f25f8-78d4-7342-b575-6a27b8532e24.jsonl`

这个会话是 Tylina 方向形成和独立仓库初始化的详细记录。后续不要只看它的最终答复，也要注意中间被修正过的判断。

已确认的关键点:

- Tylina 的目标是 Typora-like Typst 编辑器，不是 SVG 反向编辑器。
- Typst source 是唯一真实数据源，SVG 是渲染、命中、选区和局部编辑入口。
- 旧思路里尝试过 SVG visible text / debug span / `data-span` 一类路线，但普通文本 caret/source range 不能靠这些完成。
- Tinymist 的 `jump_from_click` 等价能力是普通文本点击和 caret 的前置依赖，不能后置。
- 测试 provider 只能验证 UI 消费 provider 结果，不能证明真实 source mapping 完成。
- Source lens 最终确定为 overlay / Source-Split fallback；不要规划 document-flow embedded lens，也不要把 SVG 上下切开插入 lens。
- Document mode 要保持可编译主状态，draft 可以实时尝试编译，只有成功才提交主 source。
- 编译错误时不要自动切模式，只给出是否进入 Split/Source 的提示。
- 界面要接近 Typora: 默认清爽、无常驻 diagnostics/status、无常驻 inspector、模式切换低调、Split 左源码右预览。
- 当前独立仓库使用 `pnpm`，初始化时验证过 `pnpm typecheck`、`pnpm build`、Electron binary 和 `pnpm dev` smoke。

## Tinymist

位置: `local/tinymist`

Tinymist 是 Tylina 当前最重要的参考。

### 重点看什么

- preview 点击如何跳源码。
- source 如何同步到 preview。
- diagnostics 如何从编译状态进入编辑器。
- memory files 如何同步。
- 多文件、包、字体、workspace 如何组织。
- LSP、preview、editor integration 如何分层。
- `tinymist-query/src/code_context.rs` 这类 source context / mode 判断如何区分 Markup、Math、Code。
- `tinymist-query/src/on_enter.rs` 如何处理 list、comment、equation 等 Enter 语义。
- `tinymist-query/src/completion*` 和 fixtures 如何覆盖 label/citation/function/path/snippet completion。
- semantic tokens、hover、diagnostics、definition/references、inlay hints 如何作为语言服务进入 editor，而不是由前端正则重写 Typst parser。

### 已确认的 click-to-source 链路

Tinymist preview 的点击跳源码大致是:

1. 前端在预览页上计算 page-space 坐标。
2. 前端发送类似 `src-point { page_no, x, y }` 的请求。
3. 后端拿到当前成功编译的 document/frame。
4. 后端在 frame 里命中 group/text/shape/image。
5. 普通文本按 glyph 宽度、glyph span 和 offset 判断 caret 位置。
6. 后端把 span 解析成文件路径和行列范围。
7. 编辑器打开源码并选中对应位置。

这说明 Tylina 不应该从 SVG 文本反推源码。Tylina 前端只需要收集“点在哪里”，源码位置应交给 Typst/Tinymist-aware 后端。

当前独立仓库已经验证了最小 Tinymist crates 路线: `crates/tylina-tinymist` 使用 `tinymist-world` mock workspace 编译内存 Typst 文档，扫描 Typst frame/glyph 找到源码 offset 对应页面点，再调用 `tinymist_query::jump_from_click` 反查 source range。为让 mock world 和 LSP world 复用同一逻辑，`local/tinymist/crates/tinymist-query/src/jump.rs` 的 `jump_from_click` 已从 `LspWorld` 约束泛化为 `typst::World`。同一 spike 也验证了 `jump_from_cursor` 的 source offset -> rendered positions 路线，并修正了 Tinymist 之前忽略 text node 内 offset、导致重复文本跳到 text span 开头的问题。当前还有一个实验性 JSON CLI、TypeScript Node-only adapter 和 Electron main/preload bridge，可输出真实 SVG pages 并验证未来 sidecar/provider 边界；React renderer 已显示真实 SVG，普通段落点击已能通过 Tinymist sidecar 写入 selected source range，并用 Tinymist source offset -> rendered positions 显示 caret overlay。

### 对 Tylina 的直接影响

- 第一优先级是复刻或复用 Tinymist 风格的 `resolveFrameLoc` 能力。
- Document mode 的 caret 必须依赖这类真实能力。
- 多文件 draft 后续应参考 Tinymist 的 `syncMemoryFiles`、`updateMemoryFiles`、`removeMemoryFiles`。
- source -> preview 同步可以参考 Tinymist 的 source scroll / preview scroll 思路。
- Tylina 应复用 Tinymist 的 compiler/world/query/source mapping 能力，但继续拥有自己的 Document mode、source lens、history 和用户体验。
- Tylina 的 Typst marker 判定只能把前端按键当候选 intent；最终 mode/context、identifier 边界、reference completion、on-enter 行为和 diagnostics 应尽量来自 Tinymist/Typst 语义能力。
- Source/Split、source lens、Invisible Parts strip 后续应复用同一套 Tinymist LSP/language-service bridge，避免每个浮层各自实现补全、高亮和错误展示。

### 不要直接照搬

- 不要把 Tinymist preview UI 嵌进 Tylina。
- 不要把 Tylina 做成 VS Code preview。
- 不要让 LSP/diagnostics 面板抢走 document-first 体验。

## Typst

位置: `local/typst`

重点:

- `crates/typst-ide/src/jump.rs`
- `jump_from_click`
- `jump_from_cursor`
- Typst syntax/span 相关能力
- 官方 Syntax 文档里的 Markup / Math / Code 三种 mode，以及内置 markup marker: strong、emph、raw、link、label、reference、heading、list、enum、terms、math、linebreak、symbol shorthand、code expression、escape、comment。
- 官方 Raw 文档里的 inline raw、三连 backtick raw block、language tag、`raw(block: true/false, lang: ...)`、`show raw.where(...)` 能力。Raw block 是 code block、Mermaid-like DSL 和很多代码展示包的共同 source object。

Typst 是语义基准。Tinymist 也在很大程度上围绕 Typst 的 compiled document/frame/source span 工作。Tylina 如果要判断什么是“正确源码位置”，最终要尊重 Typst 的 span 和 IDE 语义。

对 Tylina 的直接影响:

- `=`, `-`, `+`, `/`, `*`, `_` 这类常见写作 marker 默认是 Document mode 直接编辑和 preview anchor 问题，不应默认开 source lens。
- `$`, `#`, `@` 这类 mode switch、code/script 和 reference/citation 输入可以自动开 lens，并复用 Tinymist completion/diagnostics。
- `<label>` 是附着在对象上的不可见语义 token，普通文本里的裸 `<` 不能被误判成 label；像 `$ x + y $ <math>` 这类带 label 的公式要按公式加 label 的整体 source object 处理。
- Inline raw 像 strong/emph 一样属于直接 Document 写作结构；block raw/code 需要独立 code block surface，语言 tag 与代码正文分开处理。
- `show raw.where(block: true, lang: "mermaid")` 这类规则可以把 raw block 转成图形输出。Tylina 应把图形视作 raw block 的 rendered preview，点击后回到 raw source range，而不是把图形当可编辑文本。
- Escape 必须能阻止 marker 触发；identifier 中合法的 `_` 和 `-` 不能被误判成 emph/list。

## 代码块相关包

这些包不进入“逐包定制编辑器”路线，但需要作为 raw/code block source mapping 的真实 fixture。

- Codly: Universe 页面说明它通过初始化/配置后增强普通 code block，提供注释、跳行、编号、语言图标等能力。对 Tylina 的含义是: code text 仍应优先映射回 raw block 正文，装饰层不是正文。
- Zebraw: Universe 页面说明它用于 code block 行号、行高亮、headers/footers 和语言 tab。对 Tylina 的含义是: 行号、语言 tab、highlight 是装饰；能映射时原位编辑 raw text，不能映射时回到 raw block lens/Source。
- mmdr: Universe 页面说明它用 `mermaid("graph TD; A-->B;")` 或相关函数渲染 Mermaid diagram，也能通过 `show raw.where(block: true, lang: "mermaid")` 这类 pattern 做 Markdown-like Mermaid code block。对 Tylina 的含义是: rendered diagram 是 raw source 的 preview，编辑入口应回到 Mermaid source。

## typst.ts 的 Tylina 原型

位置: `local/typst.ts/projects/tylina`

这个原型已经做过很多探索，值得参考，但不能直接当当前独立仓库状态。

### 可以参考

- 真实 typst.ts browser compiler 接入。
- vector artifact -> SVG 的 renderer 路径。
- `tylina:rendered` 这类稳定测试事件。
- page metadata、page offset、page size 的收集。
- 多页点击时如何换算页内坐标。
- 编译失败时保留上一版成功 SVG。
- stale render 防护。
- 非文本 visual bound 和轻量 outline。
- Playwright 对模式切换、渲染更新、stale render 的测试思路。

### 必须避免

- 不要复活已经 revert 的 SVG visible text source mapping。
- 不要把 `projects/tylina` 的 Web-first 结构直接搬到当前 Electron 仓库。
- 不要默认修改 `typst.ts/packages/**`。

## typst.ts 仓库整体

位置: `local/typst.ts`

可参考:

- `packages/typst.ts`: browser compiler / renderer 的高层 API。
- `packages/typst.ts/src/compiler.mts`: Web compiler API、shadow files、compile/query 等能力。
- `packages/typst.ts/src/renderer.mts`: renderer session、SVG/Canvas/DOM 输出和增量渲染相关能力。
- `packages/ng/compiler`: 曾经被旧会话识别为“统一 backend 抽象”参考，支持 wasm、wasm-worker、node、cli 等方向。
- `packages/typst.node`: Electron/Node 阶段可参考的本地 compiler 路线。
- `projects/vistyp`: Monaco + Typst 预览编辑器样例，适合作交互/模块加载参考，不适合作为 Tylina 基础。
- `templates/web-react-compiler`: typst.ts browser compile/render 的 React 模板参考。
- `packages/enhanced-typst-svg`: 可看 SVG 交互/语义层思路，但不能把它当作普通文本 source mapping 的完成方案。

边界:

- `$typst` convenience wrapper 适合快速验证，不适合最终承担 Tylina 的完整编辑状态。
- 当前独立仓库不默认修改 `local/typst.ts/packages/**`。
- 如果后续必须补 typst.ts 能力，需要先在当前仓库写清楚复现、失败测试和最小上游需求。
- typst.ts 负责 compiler/renderer 很重要，但 source/doc intelligence 当前优先参考 Tinymist/Typst，而不是在前端从 SVG 反推。

## local/github/compiled

位置: `local/github/compiled`

这是后续选择真实 Typst fixtures 的重要入口。它比完整 `local/github` 更适合做测试候选，因为这里已经按“能编译/值得保留”的方向筛过一层。

可参考:

- `local/github/compiled/cetz`
- `local/github/compiled/cetz-plot`
- `local/github/compiled/fletcher`
- `local/github/compiled/showybox`
- `local/github/compiled/lilaq`
- `local/github/compiled/slides`
- `local/github/compiled/templates`

使用原则:

- 先从 `compiled` 里挑小而清楚的 `.typ` 文件做 fixture 候选。
- 不要把大语料整批复制进仓库。
- 每个 fixture 要说明覆盖什么能力，例如原生文本、数学、CeTZ 图形、Fletcher 图、Touying slide。
- 如果样例依赖外部资源或包，先记录依赖，不要为了让它过测试而改成失真的简化样例。

## local/github/compiled-typst

位置: `local/github/compiled-typst`

更适合挑最小 fixture 的入口是:

- `local/github/compiled-typst/generated/native`
- `local/github/compiled-typst/generated/cetz`
- `local/github/compiled-typst/generated/cetz-plot`
- `local/github/compiled-typst/generated/fletcher`
- `local/github/compiled-typst/generated/lilaq`
- `local/github/compiled-typst/generated/showybox`
- `local/github/compiled-typst/generated/theorems`
- `local/github/compiled-typst/generated/touying`

这些 generated 样例通常比完整仓库目录更小，适合先做 Phase 7/8 的 fixture 候选。`.prompt`、`.completion`、`.json` 等辅助文件可以帮助理解样例生成背景，但 Tylina 测试应优先挑 `.typ` 本体和必要资源。

使用原则:

- 优先从 generated 里挑最小、可解释、依赖少的样例。
- 如果 generated 样例太合成化，再回到 `local/github/compiled` 找真实项目样例。
- theorem/Touying/native 这类当前 `compiled` 分类不够直接的内容，优先看这里。

## local/github

位置: `local/github`

这是更大的原始参考语料区。它可以帮助寻找真实世界 Typst 用法，但默认不要直接从这里开始，因为规模太大、质量不一、依赖复杂。

使用原则:

- 优先使用 `local/github/compiled` 和 `local/github/compiled-typst/generated`。
- 只有这些入口没有目标类型样例时，再查 `local/github`。
- 查到候选后，先做最小化和依赖记录，再决定是否纳入 fixture。
- 不要整批复制，也不要让测试依赖庞大外部目录。

## Typesetter

位置: `local/typesetter`

可参考:

- 写作产品的 local-first 取向。
- Source editor 使用 `sourceview5`，不是 Monaco；可参考的是完整源码编辑器职责，而不是 UI 技术栈。
- 它把 completion、hover、diagnostic hover、diagnostic underline、formatting、search、comment/format shortcuts 和 UTF-8 byte offset 转换都放进 source editor/Typst system 边界。
- click-to-jump 对 `typst_ide::jump_from_click` 的使用。
- 编译失败时拒绝把旧 preview 映射到当前坏源码。
- 清爽 UI 下如何处理预览和错误。
- 已核对的关键文件: `src/editor/mod.rs`、`src/editor/view.rs`、`src/editor/completion.rs`、`src/editor/hover.rs`、`src/typst_system/ide.rs` 和 `src/preview/compilation.rs`。它的 preview jump 明确检查最后一次编译是否成功，失败时返回 `JumpResult::None`，这支持 Tylina 继续坚持 stale render 不映射。

边界:

- Typesetter 是 GTK/Rust 应用，UI 技术栈不复用。
- 它直接调用 `typst_ide` / 本地 Typst system，不是 Tinymist LSP-over-editor 架构；Tylina 可以学习职责边界，但 Source/Split 左侧更适合 Web/Electron editor + Tinymist LSP。
- 它的 diagnostics bottom sheet 不应变成 Tylina 默认常驻 UI。

## Monaco editor

位置: `local/monaco-editor`

可参考:

- Monaco 作为 Electron/Web source editor 的成熟编辑器候选，适合替换当前裸 textarea scaffold。
- `monaco-lsp-client` 展示了 Monaco model 和 LSP server 的桥接层: text model open/change/close 同步、LSP position/range 与 Monaco position/range 转换，以及 completion、hover、diagnostics、semantic tokens full/delta、document links、folding ranges、document colors、definition/references、rename、formatting、selection range、inlay hints 等 feature 注册。
- Source/Split 左侧、source lens、Invisible Parts strip 后续应尽量共享同一套 source editor/LSP bridge，而不是各自实现补全、高亮和 diagnostics。

边界:

- `monaco-lsp-client` README 标明仍是 alpha；不能未经 spike 就直接当作稳定生产依赖。
- Monaco 只负责源码编辑表面。它不能替代 Document provider/source mapping，也不能把 Source editor 的自由源码编辑规则反向套到右侧 Document target 状态机。
- 如果 Source editor 为了可读性接入 Monaco tokenizer/theme，它也只能是视觉 presentation layer；Document target、structure selection、source lens、caret/source mapping 和 invisible parts 仍必须走 Typst/Tinymist-aware provider。
- Tinymist LSP 接入前，必须先确认 Electron main/renderer 的进程边界、transport、workspace URI/memory files、UTF-16/UTF-8 offset 转换、diagnostics 生命周期和多文件同步策略。

## Tyraria

位置: `local/tyraria`

可参考:

- 纯 Web Typst IDE 的可行性。
- browser virtual FS。
- Tinymist WASM + typst.ts renderer 的组合。
- package downloader。

边界:

- Tyraria 是 typst.app-like 在线 IDE，不是 Typora-like document editor。
- 它依赖 `tinymist-wasm` 分支和较大改动面。
- Tyraria 许可证是 GPL-3.0-only；只能学习思路，不能直接搬代码，除非项目明确接受 GPL 约束。
- 当前 Tylina MVP 不押注 WASM provider。

## TyX / MathLive / Lexical / tex2typst

这些是局部输入和编辑体验参考，不是整体架构参考。

可参考:

- TyX 的局部数学和 nested editor 思路。
- MathLive 的数学输入体验和 Typst 输出。
- Lexical 的 selection/history/nested editor 工程经验。
- tex2typst 的 LaTeX 粘贴转换。

边界:

- 不采用 `.tyx` 作为 canonical document model。
- 不让 Lexical 接管整篇 Typst 文档。
- 数学输入最终仍要回写 Typst source。

## Web 富文本编辑器 / IME 参考

位置: `local/editor/*`

这些项目用于参考浏览器输入、中文 IME、selection 和事务组织，不作为 Tylina 的文档模型。Tylina 仍然只有 Typst source 一份 canonical state，Document mode 通过 provider/source patch 落回 source。

可参考:

- Quill 的 composition 处理会区分 composing 状态，并在 WebKit 场景下等浏览器完成 DOM/input 收尾后再处理 `compositionend` 后续变化。对 Tylina 的含义是: 不能假设最终中文一定只在 `compositionend.data` 或只在 `input.value`；需要同时覆盖 compositionend data、composition input fallback 和去重。
- ProseMirror view 对 composition 有独立状态、DOM observer 刷新和结束时间窗口，避免在 IME 期间把中间 DOM/selection 当成最终内容。对 Tylina 的含义是: composition preedit 是 transient input state，不能提前写入 canonical source 或 undo history。
- wangEditor 在 composition 期间标记 composing、暂停普通 beforeinput 取消和 selection 同步，compositionend 后再走插入逻辑；它也有中文输入和浏览器差异处理。对 Tylina 的含义是: 中文输入法期间不要用普通 keydown/input 路径抢写 source，也不要让 selection remap 打断候选。
- ProseMirror/Tiptap 的插件/transaction 分层可以参考，但 Tylina 的 transaction 必须是 source patch/history/draft promote，不引入第二份富文本 document model。
- Slate/Quill/Lexical 的 selection/history/nested editor 经验可以用于 source lens、code block surface 和局部编辑器，但不能替代 Tinymist/Typst-aware source mapping。

边界:

- 不采用 contentEditable DOM 作为 canonical source。
- 不用 DOM text order、visible text 或富文本 editor selection 冒充 Typst source range。
- 不把 rich text editor 的 toolbar/块级 UI 搬进 Tylina 默认 Document mode。
- 如果参考实现给出的是 browser workaround，也必须先确认 Tylina 的根因和 provider/editor-state 边界，再决定是否实现。

## Tauri / Mantine / Tabler Icons / Vite

这些当前不是核心参考。

可参考时机:

- `local/tauri`: 只有当 Electron 路线遇到明确问题，或后续要评估 Tauri 时再看。
- `local/mantine`: 只有当需要具体组件实现参考时再看；Tylina 默认不走重组件/后台系统风格。
- `local/tabler-icons`: 只有当确定图标依赖策略时再看。
- `local/vite`: 只有遇到 Vite、WASM asset、worker/HMR 打包问题时再看。

边界:

- 不要因为这些仓库在 `local/` 里就提前引入依赖。
- 不要让组件库风格破坏 Tylina 的 document-first 写作体验。

## 禁止路径

- 不要用 SVG `textContent`、可见文本、DOM 顺序或重复文本匹配源码。
- 不要为每个 Typst 包硬编码一套基础编辑器。
- 不要把 Tylina 做成普通源码 IDE。
- 不要因为某个库强大就提前引入依赖。
- 不要在没有真实 provider 时用测试 provider 冒充完成。
