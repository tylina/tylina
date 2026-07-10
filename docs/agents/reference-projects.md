# Tylina 参考项目索引

本文档说明何时看哪个 `local/` 仓库，以及哪些能力可借鉴、哪些边界不能照搬。`local/` 已被忽略，不把参考仓库或大型语料提交到 Tylina。

## 核心实现参考

### Tinymist

位置: `local/tinymist`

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

Tinymist 的 exported Outline 与 LSP document symbols 不同: 前者对应最终排版文档目录，后者对应当前 source syntax。Tylina 后续若提供 Outline，需要明确区分，不能把两者混成一个假目录。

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

参考 model/URI lifecycle、editor ownership、decorations、IME、completion/hover/diagnostics、semantic tokens、inlay hints 和多 model 管理。

Monaco 是 source editing surface，不是 Document model。任何 Monaco/Tinymist bridge 参考都要验证 Electron dispose、UTF-16 ranges、大文档和多文件生命周期。

### Tyraria

位置: `local/tyraria`

只用于研究 Tinymist WASM、typst.ts、browser VFS 和 package downloader 的组合。它是 browser IDE，不是 Tylina 的 Document-first 产品架构；当前桌面主线不因它改成 WASM provider，并且其 GPL-3.0-only 代码不能直接搬入。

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

这些是后置工具候选，不是 Core MVP 清单。Hilbert 的 PDF surrounding-word click-to-source 属于可见文本匹配，不能进入 Tylina；其巨型 `App.tsx` 和大量专用 builder 也不是 Tylina 的核心架构参考。

### Typora

仓库内截图位于 `local/images`。参考内容优先、Zen chrome、recent documents、title popover 和低打扰侧栏。不要逐像素复制，也不要把 Markdown 的一一对应假设套到 Typst。

### Slides 与 PPTX 导出

- [touying-exporter](https://github.com/touying-typ/touying-exporter): HTML 使用 SVG + impress.js，PPTX 使用每页 PNG；两者可以保留 speaker notes，PPTX 偏视觉保真而非内容可编辑。
- [typ2pptx](https://github.com/touying-typ/typ2pptx): 把 typst.ts SVG 转成可编辑 PowerPoint text/DrawingML，支持部分 math、shape、table、link 和 speaker notes，但仍明确存在转换错误与 edge cases。

`typ2pptx` 的 `foreignObject` 文本和布局启发式只允许用于隔离的 lossy export，不能进入 Tylina 的 source mapping、caret、selection 或 Document model。具体产品选择见 `product-decisions.md`。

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

- `local/tinymist` 的 `feat/tylina` 改动只有在 Tylina regression 证明必要时保留；普通上游能力足够时移除 fork 依赖。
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
