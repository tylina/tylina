# Tylina 参考项目索引

本文档说明何时看哪个 `local/` 仓库，以及哪些能力可借鉴、哪些边界不能照搬。`local/` 已被忽略，不把参考仓库或大型语料提交到 Tylina。

## 核心实现参考

### Tinymist

来源: `https://github.com/OrangeX4/tinymist` 的 `feat/tylina-web`，
构建使用父仓库固定 commit 的 `vendor/tinymist` submodule；
`local/tinymist` 仅可作为可丢弃的研究 checkout，不能成为构建输入。

这是 source intelligence、workspace、LSP 和 preview 的第一参考。

Provider 与 preview 重点:

- `crates/tinymist-query`: source context、completion、jump、on-enter 与语义查询；
- `crates/typst-preview`: long-lived compile、incremental render 与 cross-jump；
- `tools/typst-preview-frontend`: compat SVG DOM patch/page decoration；
- `tools/typst-preview-frontend-ng`: worker queue、viewport/page cache、generation guard 与 prefetch；
- `tools/typst-dom`: incremental SVG DOM 操作；
- `crates/tinymist-world` / project / vfs: memory files、resources、packages、fonts 与 workspace lifecycle。

VS Code 扩展重点:

- `docs/for-llm/vscode-ui.md` 与 `editors/vscode/package.json`；
- completion、hover、signature help、diagnostics、code action、formatting/lint/on-enter；
- syntax highlighting + semantic highlighting；
- definition、references、rename、workspace/document symbols、folding、selection ranges、links、colors、inlay hints；
- pin/unpin main、project resolution、resource paste/drop；
- Template Gallery；
- Symbol、Label、Package、Content thumbnail 与 exported Outline views；
- Document Summary、Font View、profiling 与多格式 export。

Tinymist 的 exported Outline 与 LSP document symbols 不同: 前者对应最终排版文档目录，后者对应当前 source syntax。
Tylina 后续若提供 Outline，需要明确区分，不能把两者混成一个假目录。

编辑协议优先复用 Tinymist/LSP 已有边界:

- `experimental/onEnter` 基于 Typst syntax 返回 `TextEdit[]`，renderer 不再实现 list/math/comment continuation；
- completion、format、rename 与 code action 使用 `TextEdit`、versioned `TextDocumentEdit` 或 `WorkspaceEdit`；
- `interactCodeContext` 提供 syntax-aware mode/style/path query，但它不是通用编辑器，客户端只消费结果；
- `WorkspaceEdit.documentChanges` 已能表达多文件 text edit 和 create/rename/delete resource operation，Tylina 不另造工具专用 patch 协议。
- Tinymist `ServerState::edit_source` 按 LSP content changes 调用 Typst `Source::edit`，
  preview actor 也区分 sync/update/remove memory files；
  Tylina 的长期 sidecar 应发送 ordered changed-file updates，失步时才 full resync，不为每次 keypress 重传整个 workspace。

不要直接嵌入 Tinymist preview 或 VS Code activity bar。Tylina 复用能力与生命周期，但重新设计为 document-first 产品。

### Typst

位置: `local/typst`

Typst 是语义基准。重点看:

- `typst-ide` 的 `jump_from_click`、`jump_from_cursor` 与 source span；
- syntax tree、Markup/Math/Code mode；
- heading、list、enum、terms、strong、emph、raw、label、reference、escape、comment；
- frame、glyph、shape、image 与 page geometry。

Typst source range、编译行为和 rendered frame 优先于前端对“看起来像什么”的推断。

### typst.ts

位置: `local/typst.ts`

重点看:

- compiler/renderer session 与 vector artifact；
- `diff-v1`、incremental SVG、DOM patch 和 page metadata；
- worker、viewport/page cache 与 cleanup；
- `projects/tylina/docs/agents` 对页面贴边、页间隔、stale render 和 SVG 交互的已验证经验。

不能复活旧原型的 visible-text/debug-span source mapping，也不默认修改 `local/typst.ts/packages/**`。若确实缺能力，先在 Tylina 写真实失败测试和最小上游需求。

### Monaco Editor

位置: `local/monaco-editor`

参考 model/URI lifecycle、editor ownership、decorations、IME、completion/hover/diagnostics、semantic tokens、
inlay hints 和多 model 管理。

Monaco 是 source editing surface，不是 Document model。
任何 Monaco/Tinymist bridge 参考都要验证 Electron dispose、UTF-16 ranges、大文档和多文件生命周期。

可直接复用 Monaco public model/editor 能力: selection、IME/composition、clipboard、completion/snippet、
`IModelContentChangedEvent.changes`、`pushEditOperations`、stack boundaries 与 undo/redo。固定版本源码还验证了:

- `cursorTypeEditOperations` 不是逐字建栈：普通字符、first/consecutive space 的 operation type 会形成词段边界；例如 `abc def` 的第一笔 undo 是
  ` def`；
- `cursorDeleteOperations` 按 deleting-left/deleting-right 合并连续 Backspace/Delete，并在方向、跨行或 selection 等边界关闭；
- `editStack` 压缩连续 `TextChange`，保存 before/after cursor state；`ITextModel.pushEditOperations` 是进入该 stack 的 public path；
- standalone bulk edit 只逐 model 调用 `pushEditOperations`，不支持 resource operation，也没有把多个 model 组成一个 workspace element；
- rename、code action、paste/drop controllers 通过 `IBulkEditService` apply edits，因此 Tylina 若要保证统一 repository/history，
  必须在首个 Monaco service 初始化前注册自己的 late-bound bulk bridge；只改 language provider 返回值不够；
- internal `UndoRedoService`、edit-stack elements 已实现 resource/workspace stack、group/source、multi-model undo、
  invalidated resource 与 model detach/reattach 所需机制；
  但 `MultiModelEditStackElement.split()` 会允许只撤销当前文件，non-splittable conflict 又可能触发 service flush，
  因此不能未经 adapter policy 直接当作原子 WorkspaceEdit。

因此 Tylina 不再并行实现 core patch history。
Production 只允许一个固定 Monaco 版本的 `MonacoUndoAdapter` import internal undo/edit-stack module，
用 contract/upgrade tests 封装 single model、non-splittable atomic workspace element、resource preflight、
selection restoration、dispose/reopen 和 undo routing；
diverged resource 必须在调用 service 前返回 conflict，不能进入 split/flush fallback。其它 feature code 只能使用 adapter/public model API；
未来有等价 public API 时替换 adapter 内部。

### Tyraria

位置: `local/tyraria`

只用于研究 Tinymist WASM、typst.ts、browser VFS 和 package downloader 的组合。
它的 GPL-3.0-only 代码不能直接搬入。
Tylina Web 复用自己的 Document-first renderer 与编译语义；Electron 保留原生 provider。
`local/tinymist-wasm` 提供 Web LSP driver 的研究参考，不能成为构建输入。

## 产品参考

### Typesetter

位置: `local/typesetter`

适合参考聚焦写作与本地桌面产品:

- 精简界面、自动 preview、真实 click-to-jump；
- recent files、templates、autosave 与本地 package/font 目录；
- outline、document statistics、find/replace 与 PDF/HTML export；
- magnifier、色觉模拟、centered scrolling；
- grammar suggestions、package manager 与 custom fonts；
- 编译失败后拒绝用旧 preview 映射当前 source。

它使用 GTK/sourceview 与直接 Typst IDE 调用。学习职责和 UX，不复用技术栈，也不把它的常驻 diagnostics sheet 搬进 Tylina。

### Hilbert Editor

位置: `local/hilbert-editor`

适合参考科学写作工具的可发现性:

- Monaco + live preview、多文件、main file 与 workspace search；
- Problems、Outline、word count、references/labels 与 bibliography manager；
- matrices、tables、figures、equation gallery、color/page setup；
- CeTZ/Fletcher/plots/diagrams 等视觉 builder；
- DOI/arXiv citation、data/font import、package manager 与多种 export；
- heavy tool crash isolation 与离线资源。

这些是后置工具候选，不是 Core MVP 清单。Hilbert 的 PDF surrounding-word click-to-source 属于可见文本匹配，不能进入 Tylina；
其巨型 `App.tsx` 和大量专用 builder 也不是 Tylina 的核心架构参考。

### TypFormula

位置: `local/TypFormula`；研究 checkout 固定在
`45091ea9879bedb0db77993dcbd5d7a86dac02d7`，上游为
`https://github.com/Chenyang-Wang-1999/TypFormula`，代码采用 GPL-2.0-or-later。

可借鉴的是经过真实按键和 round-trip 测试的交互分层：

- source spelling、box shape 与 caret/editing rules 分开；
- 可达 stop 属于当前实例的 source-backed hole，不是静态 shape 的属性；
- 同一时刻只有一个公式编辑 owner，输入状态不等待排版刷新；
- 分式、根式、scripts、matrix 与宏实参分别验证导航、撤销和回写。

这些概念只能用于独立设计和黑盒对照，不能复制实现。
TypFormula 使用 Python/PyQt 前端、GPL 结构编辑 core、vendored Typst engine patches 与自定义投影 IR；
其反斜杠 command mode 也不是 Typst-native source input。
Tylina 不引入这些 runtime、代码或引擎补丁，不把结构槽位另立为 canonical document state。

Tylina 当前公式主路径仍是原生 Typst Source Lens：用户输入 `alpha` 等 Typst 拼写，
Monaco 持有 caret、selection、IME 与 undo，真实编译只负责预览和确认。
只有未来 Tinymist/Typst 能在 Native 与 Web/WASM 共同提供稳定、source-backed 的 slot/target contract，
并通过普通 package、macro、失败 source 与 round-trip 验收，才重新评估结构化原位公式编辑。

### Typora

仓库内截图位于 `local/images`。参考内容优先、Zen chrome、recent documents、title popover 和低打扰侧栏。不要逐像素复制，也不要把 Markdown 的一一对应假设套到 Typst。

### Mermaid 可视化编辑

- Mermaid Live Editor 是 MIT 的 source + preview 应用，不提供节点拖拽式结构编辑；适合作为源码工具参考，不嵌入整套 Svelte 应用。
- Mermaid Chart Visual Editor 支持图形与源码同步，但属于需要账户的在线商业平台，不作为 Tylina 离线编辑依赖。
- draw.io 能把 Mermaid 转为原生图形并保留 source container，但手工几何变化会在重新生成时被覆盖，ungroup 又会删除 Mermaid source；
  不满足 canonical Mermaid round-trip。
- [OpenFlowKit](https://github.com/Vrun-design/openflowkit) 是 MIT 的 Mermaid visual editor 层，覆盖多类 Mermaid
  diagram，并在内部使用 React Flow/XYFlow。
  当前适配固定参考 commit `b8faef1071d162a36c83baeba5e1f36fe7475ac9`，
  提取其八种图族 parser/plugin/serializer 边界，
  并适配其画布工具栏、导航、右键菜单、选择和属性面板交互；
  不引入上游全局 store、AI、导出或整套应用 shell。
  Tylina 仍逐类验证 import、mutation、serialize、reparse 与真实 Typst renderer；
  partial 或 unsupported source 不算 lossless round-trip。
- React Flow 只作为 OpenFlowKit 内部画布依赖或局部基础；临时几何不能进入 canonical document。
  typed graph 必须确定性生成普通 Mermaid source，unsupported source 保留原文并回到 source editor。

### Slides 与 PPTX 导出

- [ppt-master](https://github.com/hugohe3/ppt-master) 的本地研究 checkout 固定在
  `c6ae4896da10497464ad7e87f5833bfc14321621`，上游为 MIT。
  `source_to_md`、`image_sources`、SVG mapping、OOXML budget 与视觉复核文档可用于验证输入／输出边界；
  其 Python runtime、LibreOffice automation、SVG metadata contract 和 PowerPoint-specific source model
  不进入 Tylina Web 产品依赖。Tylina-owned adapter 必须用共享 TypeScript 或 Rust/WASM 实现，
  并继续以 Typst source 为 canonical state。
  图片来源能力只借鉴其“候选 + attribution”工作流；
  不移植 Python/Pillow、环境变量 provider key、
  query 猜测、自动相关性排序或任意远端 URL 下载。Tylina 的第一条公共 provider 是 Openverse，
  由共享 TypeScript adapter 固定 API origin、明确许可政策并在导入时重新绑定 metadata。
- [touying-exporter](https://github.com/touying-typ/touying-exporter): HTML 使用 SVG + impress.js，PPTX 使用每页 PNG；
  两者可以保留 speaker notes，PPTX 偏视觉保真而非内容可编辑。
- [typ2pptx](https://github.com/touying-typ/typ2pptx) 上游为 MIT；
  Tylina fork 位于 [tylina/typ2pptx](https://github.com/tylina/typ2pptx)，
  通过 `integrations/typ2pptx` submodule 固定构建输入，并保留 `upstream` remote 供差异复核。
  上游 Python 路线把 typst.ts SVG 转成可编辑 PowerPoint text/DrawingML，
  支持 math、shape、table、link 和 speaker notes，但仍明确存在转换错误与 edge cases。
  fork 新增无 Python runtime 的 `@typ2pptx/core`：浏览器 Worker、Electron 与 Node 共用
  TypeScript OOXML/SVG converter；Web 的残余 SVG 兼容 PNG 使用 Rust/WASM `resvg`，
  Node 可使用 Rust-backed canvas。

`typ2pptx` 的 `foreignObject` 文本和布局启发式只允许用于对照 isolated lossy export，
不能进入 Tylina 的 source mapping、caret、selection 或 Document model。
Tylina 只把 fork 的几何转换与 OOXML writer 作为 isolated export core；
可编辑文本、数学分类、图片、source-backed 实色矩形、external link 与 resolved physical-page link
仍只来自真实 compiled frame、Typst AST/span 或 introspector。
Tylina 的 text runs 携带 compiler-owned line/native paragraph box 或明确 isolated 标记。
Native paragraph 只由真实 `ParElem` Tag、retained line measure 和一致样式共同建立，
并允许 PowerPoint 原生 reflow/justify。
显式分行只有在 compiler-owned paragraph identity、line order、bounds、alignment 和 spacing
全部一致时，才在一个禁止 wrap 的文本框内用 soft break 保留；其它 line 仍是独立 object。
Portable core 不得使用上游的 SVG、baseline、间距或 paragraph geometry 启发式合并，
也不得生成逐词 fragment。
复杂内容保留为按 compiled frame 顺序分段、且段内按原 SVG paint order 排列的
SVG/PNG residual layer，不能从 SVG 文本恢复语义。
具体产品选择见 `product-decisions.md`。

### Agent Skills

- [Typst documentation](https://typst.app/docs/)、
  [Typst syntax](https://typst.app/docs/reference/syntax/)、
  [official package index](https://packages.typst.org/preview/index.json) 和各 package 的 Typst Universe 页面
  是标准库与新 package recipe 的权威来源；
  外部 Skill 只能帮助做任务路由，不能替代当前官方 API 与真实编译。
- [llm-doc-skills Typst](https://github.com/alisonaquinas/llm-doc-skills/tree/main/skills/typst)
  可参考紧凑的 intent router；
  Tylina 也应只组合当前任务需要的 domain guidance，不能给每次 prompt 注入完整手册。
- [claude-skill-typst](https://github.com/lucifer1004/claude-skill-typst)
  可参考一个 Typst 核心 Skill 如何按 syntax、styling、tables、academic、conversion、package、
  debug 与 performance 拆分 progressive references；
  其 package/API 索引和 HTML/PNG 双重验证思路有价值。
- [typst-skills](https://github.com/apcamargo/typst-skills)
  可参考 Typst 与 Touying 分域和本地 reference routing，
  但大体积文档镜像、固定 CLI 与旧 package 版本不适合直接进入 Tylina prompt。
- [Typst Examples Book](https://sitandr.github.io/typst-examples-book/book/)
  可在官方资料没有解释清楚非显然语法或布局模式时提供一个聚焦例子；
  它是持续更新的非官方资料，不能替代当前版本文档、精确 package source 或真实编译。
- [Best of Typst](https://ydx-2147483647.github.io/best-of-typst/)
  可用于发现项目、package、文档站与搜索词，包括 AI／LLM 相关参考；
  自动排名只能作为线索，不能证明版本兼容、维护状态、许可证、安全性或产品适配。
- [modern-nju-thesis](https://github.com/nju-lug/modern-nju-thesis)
  可参考复杂学位论文如何分离 public façade、独立前置页、跨页 layout、无渲染 helper、
  authored content 与 assets；Tylina 只采用可泛化边界，不能复制南大规则、个人资料或
  不必要的目录复杂度，也不能把社区模板当作院校认可证明。
- [tempos-typst-slides-skill](https://github.com/OrangeX4/tempos-slides/tree/main/skills/tempos-typst-slides-skill)
  可参考 heading-driven slides、theme preservation、speaker notes 和逐页视觉复核；
  其中跨文件的 package 版本必须重新对照 Universe，不能直接复制。
- [SeaSlides](https://github.com/touying-typ/seaslides)
  可参考 source brief、主题分层、content design、executor 与逐页复核的完整演示工作流；
  Tylina 内置经过筛选的文档、主题与 recipe，记录精确 upstream revision。
  上游 Python helper 只在 `local/` research checkout 中用于对照，不进入产品 Skill 或 runtime。
- Touying 或其它 package 的领域 Skill 必须再对照官方仓库、Typst Universe
  和 Tylina 的真实 sidecar fixture；
  参考 Skill 中的固定版本、CLI、文件布局和 Agent 专用脚本不能直接成为 Tylina contract。
- 涉及排版的 Skill 先验证结构与 diagnostics，再用受限 PPI 的逐页 PNG 检查视觉结果；
  overview 只用于定位异常页，不能替代目标页的高分辨率复核。
- Typst 与 Touying 官方文档可以作为有版本、有许可证的 packaged text mirror，
  但 Agent 必须通过 index 渐进读取一个相关页面，不能把整个 manual 注入 session。
- [Scoryst](https://github.com/bernsteining/scoryst) 的本地研究 checkout 固定在
  `6b2fa734e3f7360696e8684fc076d18d66a99c73`，上游代码为 LGPL-3.0。
  Tylina Skill 只记录当前 Universe recipe、API 和可编译 fixture；
  product runtime 通过 Typst package 加载，不复制或重新许可上游实现。

## 输入与局部编辑参考

`local/editor/*`、Lexical、ProseMirror、Slate、Quill、Tiptap、wangEditor 可用于研究:

- composition/IME lifecycle；
- browser selection、pointer drag 与 focus；
- transaction、history 与 nested editor；
- clipboard 和 beforeinput。

只学事件边界，不引入 contentEditable canonical model。

MathLive、TyX、Quiver、Excalidraw 等可以用于后置数学/diagram editing surface 调研。生成结果必须是可理解、可继续编辑的 Typst source。

## Fixture 语料

位置: `local/github/compiled`

优先从已编译语料选择最小但真实的 fixture:

- native prose、中文、数学、table/figure/raw；
- CeTZ、Fletcher、Lilaq、Touying、Theorion、showybox；
- 论文、slides、template 与大文档性能样例。

使用原则:

- 不整批复制语料；
- 保留真实结构，不为通过测试改成失真样例；
- 记录必要 package/resource/font 依赖；
- 每个 fixture 只承担清楚的行为或性能验收。

## Fork 与许可证

- `OrangeX4/tinymist` 的 `feat/tylina` 改动只有在 Tylina regression 证明必要时保留；普通上游能力足够时移除 fork 依赖。
  Tylina 必须固定远端 commit 或发布 tag，不能依赖会漂移的 branch head。
- 修改 Tinymist/typst.ts 时优先最小、可测试、可上游的 patch。
- 参考项目的 UI、代码和素材在复制前必须核对许可证。产品思路可以学习，代码不能因为在 `local/` 就直接搬入。

## 选择顺序

遇到问题时按以下顺序查:

1. 语义、mapping、LSP、preview: Tinymist / Typst；
2. incremental SVG 与 renderer: typst.ts / Tinymist preview；
3. Source editor: Monaco / Tinymist VS Code extension；
4. 写作产品与工具可发现性: Typesetter / Hilbert / Typora screenshots；
5. IME 与 browser editing: `local/editor/*`；
6. 真实验证: `local/github/compiled`。

参考项目只提供证据。最终设计仍由 Tylina 的 source-backed、Document-first 目标决定。
