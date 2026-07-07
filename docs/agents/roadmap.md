# Tylina 路线图

本文档是 Tylina 的主路线图。它写给后续 agent，也写给未来开 goal 实现功能时的自己。重点是目标、用户体验、产品边界、阶段验收和当前判断；具体协议、类型、内部接口和依赖选择，等实现到对应阶段并验证后再写进实现文档。

当前仓库: `/Users/orangex4/workspace/typst/tylina`

主要参考:

- `local/tinymist`
- `local/typst`
- `local/typst.ts` 的 `tylina` 分支
- `local/typst.ts/projects/tylina/docs/agents`
- `local/github/compiled`
- `local/github/compiled-typst/generated`

当前仓库已经是独立 Electron 应用，不是旧 `typst.ts/projects/tylina` Web 原型。旧原型的经验要吸收，但不能把旧原型已经具备的能力当成当前仓库已经具备。

相关设计文档:

- `docs/agents/document-editing-model.md`: Document-level 光标、占位锚点、selection、source lens、`set`/`show` rule 和 Document-only 编辑反馈原则。

## 一句话目标

Tylina 要做一个 Typora-like Typst 编辑器: 用户主要面对渲染后的文档，能自然点击、输入、选择、复制、删除和局部编辑；Typst source 仍然是唯一真实数据源。

## 当前判断

Tylina 可以接近 Typora 的体验，但不能把 SVG 当成可逆文档模型。

正确方向是 source-backed WYSIWYG:

- Typst source 是唯一 canonical state。
- 渲染结果是视觉层、点击层、选区层和局部编辑入口。
- typst.ts incremental SVG 中可能包含 `foreignObject` / HTML semantic text layer；Tylina 当前视觉和编辑路径不使用这层。它必须不可见、不可选、不可交互，默认 caret、selection、copy/cut/paste 和 source lens 都走 provider/source range；不能把这层当 DOM-backed 文档模型或 source mapping 来源。
- 每次编辑最终都回写成 Typst source patch 或资源文件 patch。
- 普通 Typst、数学、多文件、Touying、CeTZ、Fletcher、theorem/theorion 等内容，基础能力都应该走同一套机制: 能编译、能预览、能从渲染位置回到源码、能打开局部源码编辑。
- 包专用控件可以以后做，但不是 MVP 前提。
- 不承诺任意 SVG 图元都能反向还原为包语义并拖拽编辑。
- 不把 Source mode 当作普通用户体验的替代品。

这意味着 Tylina 的难点不是“把源码显示漂亮”，而是保证文档上的操作总能对应到可靠的 Typst source range。

## 实现判断纪律

Tylina 的每一步实现都要先判断方向是否符合最终产品，而不是只看某个局部测试能不能变绿。

- 性能、编译、渲染、source mapping、编辑模型属于架构问题；动手前必须先确认参考实现、当前数据生命周期和目标用户体验。
- 对 Tinymist 相关能力，优先问“这个实现有没有保留 compiler/world/compiled artifact 的生命周期”。如果每次 query 都重新启动进程、重新构建 workspace、重新完整编译，它只能是 spike 或诊断工具，不能算实时编辑能力。
- 优化一次性进程启动、改成直接运行二进制、缓存单个函数结果，都不能冒充增量编译。正确方向必须接近 Tinymist 的 memory files、compile server、compile view 和当前成功 artifact 复用。
- 对旧 `typst.ts/projects/tylina` 已经验证过的 UX 细节，例如 SVG 贴边显示、页间 `#fafafa` 分隔、错误时保留成功预览，要先复核旧实现再改，不要重新发明一个相反的界面。
- 对旧代码和旧测试也按同一原则处理: 如果它们保护的是旧设计、scaffold 行为、heuristic fallback 或已被当前文档否定的体验，就删掉或改成新验收；不要为了让旧测试继续通过而保留错误产品方向。不要保留已经被证明有害的兼容/fallback 运行路径；确实需要过渡代码时，必须写清删除条件，不能让它继续成为默认路径。
- 对代码组织也按同一原则处理: App、editor-state、provider adapter、source lens、Document target、keyboard/navigation 和测试不应长期堆在超过上千行的单文件里。后续实现 lens、target-aware 方向键、Backspace/Delete、IME 和 LSP surface 时，优先拆成有清楚职责的模块和测试文件；不要为了快一点继续把状态机、UI、provider 调用和测试 fixture 混在一起。
- Phase 0 ~ Phase 6 是基础能力轨道，不是瀑布。测试栈、真实编译/渲染、source mapping、Document caret/input、selection、placeholder anchor、source lens 和错误恢复要用最小纵向切片同步推进；后续行为暴露前置问题时，应回头修正前置能力，而不是等某个 phase “全部完成”才开始，也不是无视依赖强行并行。
- 如果一个方案只是“更容易实现”或“更容易测试”，但会把最终 Typora-like Typst 编辑器带向错误架构，就必须停下来重查 docs 和参考仓库。

## 当前总体优先级

后续执行不要按 Phase 编号机械推进，而要按最能保护 Typora-like Typst 体验的顺序收敛:

1. 优先推进 SVG 增量和毫秒级 warm edit 性能。当前已是 long-lived sidecar compile path，并已接入第一版 `compileToIncrementalSvgFrame`、Tinymist/typst.ts 风格 `new` / `diff-v1` frame、renderer 侧 typst.ts `RenderSession.manipulate_data("merge")` + `render_svg_diff` + `patchRoot`；App/Desktop IPC/preload/renderer state/高层 sidecar client 都不再暴露旧 `compileToSvgPagePatch`。Document 默认视觉层必须模仿 Tinymist compat preview 的 SVG DOM 分页机制: `render_svg_diff` 后按 `.typst-page` 元数据插入白色 page rect、page transform、clip path 和页间 `#fafafa` 背景间隔；不要退到模糊 canvas/raster。`IncrementalSvgDomRenderer` 保留 typst.ts render window 能力用于 benchmark 和后续 SVG page/cache 架构，但 App 当前不能把 scroll-only viewport partial window 直接 patch 到单个 SVG root，因为真实窗口会让视窗外页面空白。Tinymist NG 的 worker/canvas/page cache 可以作为性能调度参考，但不能成为 Tylina Document 默认渲染路径。它仍不是完整 Tinymist preview/typst.ts 性能形态: 还要做 SVG page cache、worker render queue、generation guard、cleanup 语义和 idle prefetch，并补 scroll/caret 稳定和大文档真实 UI 压测。验收必须用 Touying/Lilaq/Fletcher/论文 fixture 的单字符输入、Backspace、paste、IME preedit、source lens draft、source mapping query 和 SVG update 覆盖，目标是 warm edit 进入毫秒级，并且不会吞输入或让旧 render 覆盖新状态。
2. 紧接着实现真正的 Typora-like workspace/sidebar/draft/main file 体验。右上角 workspace 按钮打开低打扰侧栏；默认收起，Document-only 保持清爽。展开后的第一层是 Workspaces/Recent: 最近打开过的 workspace 文件夹、单独打开的 `.typ` 文件和 Tylina Draft，并提供打开文件、打开文件夹、新建 Draft。Draft 不是单个假路径，而应是 Tylina 自己持久化目录里的多草稿集合: 用户可以同时有多个 Draft，每个都是单 `.typ` 文档，并有 stable id、内容、标题/预览名、更新时间和 dirty/saved 状态；只有保存、另存为或 `Cmd+S` 等明确保存动作才写入用户选择的真实目录，保存后从 Draft 集合移出，未保存时重启也不能丢失，并且可以在侧栏删除或重命名。只有真实 workspace/folder 才进入 Files/file tree；单文件和 Draft 永远不进入 Files 视图，也不显示假文件树。进入真实 workspace 后才显示轻量 file tree；单击 `.typ` 打开/聚焦左侧 Monaco source editor，双击 `.typ` 才切换当前 main file，并让编译、预览、source mapping、Monaco model、Tinymist diagnostics 跟随。需要同时设计可审计、可删除、可迁移的最近列表、Draft autosave/recovery、view preference 和真实文件 autosave 持久化边界；不要把状态散落在不可控缓存里。当前第一版 app data 持久化使用 `v1/settings.json`、`v1/recent.json` 和 `v1/drafts/<id>/main.typ + metadata.json`: settings 保存低频设置，recent 保存最近列表和非 Draft workspace snapshot，Draft 文件只写在 Tylina app data 内；普通 `.typ` 文件和真实 workspace 目录不会被写入 metadata。侧栏第一层已显示 Recent，并接入真实打开 `.typ` 文件、打开 workspace 文件夹、重新打开 recent workspace/file/Draft 和新建 Draft 的入口，文件夹扫描会把 `.typ` 作为 source files、常见图片/数据/bib/字体作为 resources。恢复后重新走真实 first render，不保存旧 SVG 或 provider mapping。它还不是完整磁盘 autosave、recent 删除/重命名、Save/Save As 流程、资源编辑/保存或真实窗口级文件树 UX 验收。
   Template Gallery 属于这个 workspace/new project 体验，而不是假示例生成器。入口应在原生菜单 `Templates` 中: 第一项打开模板浏览窗口，分隔线后显示最近打开过的模板。模板列表来自真实 Typst Universe/Tinymist template metadata，支持搜索、分类、学科和收藏；初始化必须调用 Tinymist 的真实 template init 能力，并复制 `typst.toml` 里 `[template].path` 指向的整个 template 文件夹，`[template].entrypoint` 只决定打开/设为 main 的文件，不能只复制入口文件。模板可以初始化为 Tylina Draft，也可以让用户选择文件夹创建真实 workspace；Draft 仍写入 Tylina app data，最近模板和收藏放在 `v1/templates.json`，不要把普通用户目录写入 Tylina metadata。
3. 继续推进 Source/Split 与 Monaco/Tinymist LSP 质量。左侧 Source editor 已从裸 textarea 推进到第一版 Monaco surface，并有第一版 diagnostics、completion、hover、signatureHelp、documentHighlight、documentLink、foldingRange、documentColor、colorPresentation、definition、references、documentSymbol、selectionRange、rename、formatting、codeAction、semanticTokens、Tinymist TextMate syntax tokenization，以及底层 inlayHint transport/mapping。Monaco LSP providers 已从 Source editor React UI 文件拆到独立 provider 模块；Tinymist completion mapper 也已从通用 language-features mapper 拆成独立模块，Source 和 lens 共享同一套真实 completion item、resolve、commit characters、additionalTextEdits 和 structured label 映射；providers 应在 session/languageId 维度常驻，请求时检查当前 URI 已 open；不能绑定到每次 source version sync 完成后的瞬时布尔值，否则快速输入会卸载 completion provider。Source editor 的 inlay hints 仍必须走真实 Tinymist/LSP provider；当前已有第一版 stale-while-revalidate cache，只复用上一份真实 Tinymist hints，source lens 缓存还必须匹配当前 lens 的真实 source range scope，后续还要继续做真实窗口闪烁验收、节流、refresh 策略或用户开关，不能用假 inlay 或完全绕开真实 provider。真实 Tinymist LSP smoke 已确认 `$ a $`、`$ al $`、`$ alph $` 都返回 `alpha`；如果 Source/Split UI 不弹，应优先查 Monaco provider lifecycle、model sync 和 UI filtering，而不是伪造 completion。Source lens 已有第一版 Monaco surface、Tinymist completion range remap、commit characters、hover、signature help、documentHighlight/documentLink/documentColor/colorPresentation remap、definition/references lens-local remap、documentSymbol lens-local remap、prepareRename/rename lens-local WorkspaceEdit remap、selectionRange remap、rangeFormatting/codeAction text edits/resolve remap、局部 diagnostics marker、full/delta semantic tokens remap、inlay hint/resolve remap 和第一版 inlay stale cache；后续还要补跨文件/复杂项目 navigation/rename UX、真实复杂项目 language feature、Document/lens diagnostic UX 视觉验收、Tinymist 侧 range semantic tokens 支持、code action command 执行安全模型、复杂 resource edit/quick fix 质量、完整 inlay refresh/真实窗口闪烁验收、颜色 picker 真实 UX、formatter 配置/触发时机和 Invisible strip 复用。
   Source lens Monaco 现在使用独立 `tylina-source-lens-typst` language id，并注册同一套 Tinymist TextMate tokenizer/theme 和 lens-local LSP providers；Source editor 仍使用 `typst` language id。这样 lens 能继续复用真实 Tinymist completion/semantic/inlay/diagnostics，又不会把每个 lens 的 provider 叠到全局 Source editor 上。`#` code lens 和 `@` reference lens 打开后会触发 Monaco 原生 suggest，优先让真实 Tinymist completion 直接可见；inline math 和其它结构 lens 先保持克制。

4. 稳定 Document surface 一致性和事件链路。Document-only 与 Split 右侧 Document 必须是同一套输入、点击、IME、方向键、selection、scroll 和 focus 逻辑；Split 只多显示左侧 Source editor。`#`、`$`、`@`、可附着的 `<label>` 等自动 source lens 触发也必须同时覆盖 Split 右侧 Document；当前第一版已修正 trigger draft 的 active editing surface 判断，使 Split 右侧 Document 不再因为 `mode === 'split'` 跳过 `#/$/@` lens；`<label>` 也已接通 heading 尾部 collapsed caret 的 provider 查询和 lens-local label draft 触发链路，source replacement 使用对象后分隔空格加 ` <_>` 并选中 `_`，避免空 label `<>` 在真实 Typst 中可见渲染。source lens 鼠标外部点击 finish 已有第一版真实窗口证据: 成功 draft 提交、失败 draft 取消。figure/display math/theorem/package 输出 target、结构 selection 后 `<`、真实键盘路径、`<label>` commit/cancel/blur 和相邻 Document target 迁移仍要补。
5. 做实 Document target / caret / selection 状态机。普通可编辑文本显示 caret；非文本可见对象、复杂结构和可扩选块显示 provider-backed selection；方向键、鼠标点击、拖选、Shift 选区、Backspace/Delete 和 Enter 都必须从当前 target 的边界继续，而不是按源码 offset 猜。
6. 优先解决空结构 placeholder / anchor。`= `、`- `、`+ `、`/ `、空段落、连续 Enter、空 style/raw run、lens commit 后无 span 的边界和空白输入后的 caret 都必须产生真实可编译、可映射的 span/bounds，替代旧 fake caret / heuristic fallback；canonical source 不能被占位符污染。Renderer 的旧 input bridge 坐标复用以及 `tylina-tinymist` 的 raw 空行/空 marker 相邻坐标推断已删除，不能重新加回来。
7. 收敛 lens 机制和 UI。`$`、`#`、`@`、`<label>` 和复杂 selection 通过克制 source lens 编辑；lens 要 live draft 编译、成功才提交、失败只局部提示、Enter/check 确认、Esc/x 取消，位置不遮挡当前编辑区块。
8. 建立 Invisible Parts Mode。Option/Alt 是显示所有 invisible parts 的入口，但显示形态要分层: Document/page 开头的 prefix code area、页面之间的 page-between code area 和文档末尾的 suffix/global code area 直接展开为轻量 source strip；页内 invisible source 显示克制的半透明 affordance/区域，点击后打开对应 source lens-like editor。方向键/Backspace/Delete 从 visible target 边界遇到 invisible segment 时，也可以直接打开对应 strip 或 lens；lens/strip 内部方向键先移动源码光标，到边界后继续方向键应按失焦 finish 规则离开并回到 Document target。
9. 扩展复杂结构和 package 体验。figure/table/raw/code block/theorem/showybox/CeTZ/Fletcher/Touying 等先保证点击、selection、扩选、source lens 和错误恢复一致，再做专用控件。

## 产品边界

Tylina 不是普通源码 IDE，也不是把 Typst 文档转换成另一个富文本模型的编辑器。

Tylina 要坚持:

- document-first，而不是 IDE-first。
- source-backed，而不是 DOM-backed。
- local-first desktop 写作体验，而不是在线 IDE。
- 自然编辑路径优先，而不是要求用户记住大量结构命令。
- 可编译主状态优先，而不是让文档面频繁崩成错误页。

Tylina 不应该变成:

- Tinymist preview UI 的嵌入壳。
- VS Code preview 的复制品。
- Lexical/ProseMirror 维护另一份 canonical document model 的编辑器。
- 为每个 Typst 包硬编码一套基础编辑器的系统。
- 只会切到源码让用户自己处理的源码工具。

## 为什么多参考 Tinymist

Tinymist 已经解决了 Tylina 最关键的一类问题: 预览位置和源码位置之间的关系。

Tinymist preview 的点击跳源码不是靠 SVG 文本匹配，而是:

```text
用户点击预览页
  -> 前端计算 page-space 坐标
  -> 后端拿到当前成功编译的 Typst document/frame
  -> 在 frame item 上命中 group/text/shape/image
  -> 普通文本按 glyph span 和 offset 判断 caret 位置
  -> 解析成文件路径、行列范围或字节范围
  -> 编辑器打开并选中源码
```

旧 `local/typst.ts/projects/tylina/docs/agents/reference-projects.md` 记录的更具体路径是:

1. preview 前端点击后计算 page-space 坐标并发送 `src-point`。
2. preview actor 接收请求并转成 frame location resolve。
3. render actor 使用当前成功编译结果解析页号和坐标。
4. compile view 拿到对应 page frame。
5. `tinymist_query::jump_from_click` 在 Typst frame 上递归命中。
6. 文本命中按 glyph span 和 offset 决定 caret 在字符左侧还是右侧。
7. span 被解析成文件路径和源码范围。
8. 编辑器收到 source scroll 请求后打开文件并设置 selection。

这条路线对 Tylina 很重要，因为 Tylina 想做的不是普通左源码右预览 IDE，而是用户直接在文档上操作。普通文本点击、caret、选区扩展、source lens、错误恢复，都依赖可靠的 source/doc 映射。

因此当前主线应该优先参考 Tinymist/Typst 的真实 source mapping 能力。WASM/Tyraria 证明纯 Web 有希望，但目前不作为 MVP 主线。旧 typst.ts Web 原型证明了 browser compile/render 可行，也证明了 SVG visible text mapping 路线不可靠。

当前独立仓库已经完成第一条最小验证: 通过本地 Tinymist crates 编译内存 Typst 文档，并用真实 Typst frame/glyph span 打通 source offset -> page point -> source range。现在还有实验性 Rust JSON CLI、TypeScript Node-only adapter 和 Electron main/preload bridge，可输出真实 SVG pages，并且 React renderer 已显示最小真实 SVG 页面。普通段落、标题和 inline math 点击已经能通过 Tinymist sidecar 写入 selected source range，并用 Tinymist source offset -> rendered positions 显示 caret overlay；caret 会闪烁，高度来自 provider 返回的当前位置 text size，而不是固定 CSS 高度，竖直位置会按实际 TextItem glyph visual bbox 居中，避免中文行里整体偏上。Source mode 和 Split mode 左侧源码也能定位到同一 main-file source offset。源码修改后如果下一次编译失败，当前 renderer 会保留上一版成功 SVG，通过 source revision 防护避免旧预览映射到当前坏源码，并在底部显示轻量错误提示而不自动切模式。

当前 Electron 路径已经从实验性一次性 sidecar 查询推进到最小 long-lived sidecar/session: `tylina-tinymist --serve` 进程启动后持有 workspace、Tinymist universe、当前成功 snapshot 和 source mapping 状态；源码编辑通过 memory file 更新触发重新编译；预览、click-to-source、source offset -> rendered positions 都查询同一份当前编译视图。TypeScript sidecar adapter 负责 JS/textarea UTF-16 offset 与 Rust/Tinymist UTF-8 byte offset 的转换，这对中文和中文之后的英文位置是基础要求。当前 sidecar 的 mock workspace 已注入 Tinymist system font resolver，中英文混排真实渲染不再显示 tofu 方框。一次真实 Electron/CDP 检查中，小文档从 Source mode input event 到两页成功 Typst SVG 预览约 52.5ms。当前还完成了第一个 source-backed Document mode 输入切片: 真实预览点击折叠为 caret，普通字符、Enter、Backspace、Delete、paste、单步 undo/redo 会回写或恢复 source，连续普通输入会合并为一个 source patch undo step，第一版 IME compositionend commit 会写回 source，重编译成功后再用 Tinymist source offset -> rendered positions 重新显示 caret；中英文输入、Delete、paste、单步 undo/redo、连续普通输入合并后的 undo/redo 和中文 composition commit 已通过真实窗口截图验证。当前还完成了第一版 Document draft/committed source 分层: Document 输入先进入 draft，真实 Typst 编译成功后才 promote 到 committed workspace/history，编译失败时保留上一版成功 preview、source revision 和 history；中英文混合失败 draft 和成功 composition promote 已通过 Electron/CDP 验证。当前还完成了第一版非折叠 source range overlay: Source/Split 源码选区写回 selected range，Document preview 通过 Tinymist sidecar 的 source range -> rendered selection boxes 能力显示半透明 selection box；跨源码行/跨视觉行的中英文混排选区会由 Typst frame spans 生成多个 boxes，普通 Document 点击 collapsed range 仍显示 caret。当前还完成了第一版 selected source copy/cut: copy/cut 只读取 main-file selected source range 写入 `text/plain`，cut 走 pending draft，真实编译成功后 promote 并 remap caret；中英文混排选区已通过 Electron/CDP 验证。当前还接入了第一版 provider-backed selection ladder: Rust provider 复用 Typst `LinkedNode` 源码语法树逐层返回候选 source range，sidecar/TS/Electron 保持中文相关 UTF-16/UTF-8 offset 转换，当前键盘入口已从旧的 `Alt+ArrowUp` 迁到 Primary+Shift+ArrowUp（macOS 为 `Cmd+Shift+ArrowUp`，其它平台通常为 `Ctrl+Shift+ArrowUp`），不再占用 Option/Alt；中英混排文本从 `English` 扩到 `中文段落 English mixed words.` 已通过真实 Electron/CDP 截图验证，figure caption 中的 `English` 也已通过 Rust provider、JSON CLI 和 TypeScript long-lived sidecar client 验证可以扩到包含 `rect(...)` 与 `caption: [图注 English mixed]` 的 bounded `figure(...)` 调用。当前还接入了第一版 Primary+Shift+ArrowDown 缩选: UI 保存 provider-backed ladder 历史，缩选回到上一层已验证 source range，而不是让前端从 SVG/DOM 或源码文本猜更小范围；真实 Electron/CDP 已验证 `Typst` caret 扩到整行后能缩回原 caret。鼠标/菜单可发现入口仍待补齐。当前还接入了第一版 source lens live draft: Document selection overlay 旁显示 `{}` 小按钮，打开局部 source editor 时保留渲染选区高亮；输入会生成临时 preview patch 并触发真实 Tinymist 编译，成功时更新 SVG 但不推进 committed source revision/history，失败时保留上一版成功 preview 且只在 lens 内显示局部错误；提交后才写入 source patch history，Escape 取消恢复原 source 和 preview。早期 source lens live preview、debounce、局部错误、提交和 undo 已通过 textarea 版真实 Electron/CDP 验证；当前 lens 正在迁到 Monaco surface，仍需重新做真实窗口视觉和补全验收。当前还修正了真实 preview click 直接返回粗 range 的第一批 fixture: 点击 rendered `#rect(...)` shape 会得到对应函数调用 source range，并用 shape bbox 画出 Document selection overlay；点击 display equation 内部会得到整个 equation body source range；点击 `#figure(...)` 内部非文本主体会得到整个 figure 调用 source range，并用同一条 overlay 路径覆盖 source-backed figure 内容。当前还完成了第一版 package 输出验证: sidecar world 保持内存 workspace 为 source/resource truth，同时通过 Tinymist `HttpRegistry` 和 system package cache 解析 `@preview` 包；缓存中的 `@preview/showybox:2.0.4` 可以真实编译，showybox body 的中英混合 source offset 可以映射到 rendered position，body source range 可以生成 provider-backed selection boxes；`@preview/cetz:0.4.2` 的 canvas/content 中英混合 label、`@preview/cetz-plot:0.1.3` 的 plot legend 中英混合 label、`@preview/lilaq:0.6.0` 的 diagram/plot legend 中英混合 label、`@preview/fletcher:0.5.8` 的 diagram/node 中英混合节点、`@preview/theorion:0.4.0` 的 theorem body 和 `@preview/touying:0.7.3` 的 simple-theme slide body 也已验证 rendered position 与 selection boxes，其中 cetz-plot/Lilaq legend label 和 Touying first slide body 还验证了 rendered point -> source range，Fletcher 在精确 glyph range 缺失时会沿 selection ladder 回退到可渲染父范围，Theorion body selection ladder 能扩到 theorem call/block，Touying 不同 slide body 能映射到递增 pageIndex。provider unavailable 状态也已有轻量 UI: 无 preload/provider 时显示底部 notice 且不启用 Document 点击/键盘编辑，provider 可用时不显示 notice；默认 Typst fixture 已覆盖中文和英文。这个结果只证明当前最小 serve/session/input/history/draft/selection/plain-text-clipboard/selection-ladder-text/source-lens-live-draft/shape-range/block-math-range/figure-range/cross-line-selection/showybox-package-body/CeTZ-cetz-plot-Lilaq-Fletcher-Theorion-Touying-package-mapping/provider-unavailable 方向成立；它还不是最终 packaged native sidecar、多文件 workspace、跨平台字体验收、完整 diagnostics、富剪贴板、更多 selection ladder 跨元素 range、完整 source lens positioning 或完整 Document editing 流程。下一步继续验证更多 package 跨元素 range、滚动同步、完整 source lens positioning，以及真实平台 IME/composition 全路径、source lens/Source/Split 草稿边界、selection/scroll 和错误恢复。

最近补充的 package UI 纵向切片是 cetz-plot: 真实 Electron/CDP 从 `@preview/cetz-plot:0.1.3` 的 rendered legend label 点击进入 provider-backed selection，通过 selection ladder 扩到 `中文 Plot English curve`，打开 source lens 后改成 `中文 Plot Edited English curve`。预览阶段真实重编译成功但不推进 committed source revision；提交后 source revision 前进，Source mode 里旧 label 消失、新中英 label 存在。这个切片只证明 package literal 的第一版 source lens live preview/commit 方向成立，不代表 plot 参数专用控件、Lilaq/Theorion/Touying 真实 source lens UI 或所有包结构都完成。

随后补充的中等块切片是 Theorion theorem body: 真实 Electron/CDP 从 `@preview/theorion:0.4.0` 的 rendered theorem body 点击进入 provider-backed selection，通过 selection ladder 扩到 `中文 theorem body with English text.`，打开 source lens 后改成 `中文 theorem body with Edited English text.`。预览阶段真实重编译成功但不推进 committed source revision；提交后 source revision 前进，Source mode 里旧 body 消失、新中英 body 存在。这个切片证明 theorem body 可以沿同一套 source lens live preview/commit 路径工作，不代表 theorem title、参数专用控件或完整 theorem 编辑器完成。

Lilaq 也补齐了同类 package literal 验证: 真实 Electron/CDP 从 `@preview/lilaq:0.6.0` 的 rendered legend label 点击进入 provider-backed selection，通过 selection ladder 扩到 `中文 Lilaq English series`，source lens 里改成 `中文 Lilaq Edited English series` 后能实时重编译预览，提交后 Source mode 中旧 label 消失、新 label 存在。这个结果只证明 Lilaq legend label 的 source-backed 局部编辑路径，不代表 diagram/plot 参数专用 UI 完成。

多文件能力已经进入第一版后端验证，但还没有形成完整 workspace UX。当前 `workspace.files` 中的 imported Typst file 会进入真实 Tinymist sidecar；最小 `#import "dep.typ"` fixture 已验证 imported file 内中英混排 source offset 可以映射到 rendered positions，反向点击也回到 imported file 的 source range。当前 `#include "chapter.typ"` 也已通过真实 sidecar 验证: included file 内中英混排 source offset 可以映射到 rendered positions，反向点击回到 included file source range，long-lived serve session 更新 included memory file 后下一次编译会更新结果。long-lived serve session 会把每次请求的 `workspace.files` 视作完整内存文件集合，并移除本次请求里消失的 memory file，避免继续使用 stale import。renderer state 现在也能让 source lens draft 作用于 imported file: draft compile workspace 更新 `dep.typ` 而不是 main file，提交后形成 `dep.typ` source patch history，undo 可还原 imported file；App 的 compile request key 会覆盖非 main file draft 内容。Source/Split pane 也能跟随 imported file source range，显示对应 file 的源码并把编辑/undo 作用于该 file path。workspace sidebar 也有第一版 folder-aware file tree model/UI，可以从 `WorkspaceState` 展示 nested files、untitled/project、unsaved 状态、source/resource counts，并双击 `.typ` 切换 main file。workspace resource 有了第一批后端验证: 带 `contentsBase64` 的内存 SVG image resource 会通过 TypeScript sidecar client 传到 Rust sidecar，写入 Tinymist MockWorkspace bytes，真实 `#image("asset.svg")` 可以编译成 SVG page；`read("data.txt")` 和 `csv("items.csv", row-type: dictionary)` 可以读取内存 data resource bytes，long-lived serve session 更新 CSV data resource 后下一次编译结果会变化。package cache 也有了第一批后端验证: 默认 system `@preview` package cache 可供 sidecar 编译和 source mapping 查询使用，并已用 showybox、CeTZ、cetz-plot、Lilaq、Fletcher、Theorion、Touying 的中英混合小样例覆盖第一批 package 输出定位。未完成部分仍包括真实打开/创建项目、文件系统扫描、多 workspace collection、完整图片/数据/字体资源、可配置 package path/cache path、离线/下载错误 UX、UI/IPC 层的完整 memory files/resources 同步和真实窗口跨文件/source lens/package selection UX。

## 用户体验原则

Tylina 是 document-first，不是 IDE-first。

- 默认只显示文档和很少的 chrome。
- 用户看到内容后，应该能猜到怎么改: 点击、输入、选择、复制、删除、粘贴、局部编辑。
- Source mode 可以存在，但不能变成普通修改的必经路径。
- Split mode 用于理解源码和渲染关系、处理复杂错误和长块编辑。
- 文件树默认不打扰写作，需要打开项目、切换文件或处理多文件时再出现。
- 没有错误时，不显示常驻 diagnostics/status 面板。
- 有错误时，尽量在相关位置给轻量提示，保留上一版成功预览，不突然把用户丢进 IDE。
- 不做常驻右侧 inspector。属性修改优先通过上下文浮层、inline controls 或 source lens。
- 不把快捷键设计成唯一入口。快捷键可以提高效率，但基础操作必须可发现。
- AI 以后可以帮助解释、改写和生成 patch，但不能成为核心编辑能力的唯一入口。

## 界面原则

Tylina 的第一屏应该是可用的文档编辑面，不是 landing page，也不是 IDE 仪表盘。

- Document mode 默认沉浸显示文档本身。
- 模式切换应该是低视觉权重的小图标按钮，而不是很显眼的大段 segmented control。
- Document / Source / Split 都要支持，但默认不把源码占在屏幕上。
- Split mode 默认左边源码、右边预览，符合常见源码和预览关系。
- SVG 页面外部不需要明显边框、阴影或大留白。
- 多页之间需要轻微分隔，优先窄的浅灰色带，例如接近 `#fafafa` 的页面间隔。
- SVG 自己内部的页边距属于 Typst 文档内容，不由 Tylina 随意裁掉。
- 没有错误、没有选区、没有主动打开文件树时，界面不应该出现额外说明文字、状态栏或 inspector。
- 初始加载、打开项目、启动 provider、加载资源/字体/包和等待第一次真实编译时，应显示明确 loading/progress/skeleton 状态；不能用假文档、假正文或 scaffold 预览冒充已经可编辑的 Document 页面。
- 所有浮层、source lens、错误提示和模式按钮都要通过真实截图检查，避免遮挡文字或显得像后台系统 UI。
- 真实截图/自动化点击必须先确认命中真实内容: 文本点击应从 SVG glyph/group/line bbox 或 provider 命中区域选点，不能用页面百分比或空白点击结果判断编辑能力。
- 新增 UI 行为时要优先拆清模块边界。`App.tsx`、`editor-state.ts` 或测试文件继续膨胀到上千行时，应按 PreviewPane、Document input bridge、source lens、SourcePane、provider bridge 等边界拆分，而不是继续追加条件分支。

### Natural Reachability

Tylina 的整体交互目标是让用户容易猜到如何完成修改。理想状态接近 Typora: 用户看到文档内容，直接点击、输入、选择、复制、删除或打开贴近内容的小编辑器，就能完成大部分工作。

优先级是:

1. 能直接在文档面上完成，就直接完成。
2. 不能直接完成时，打开贴近内容的 source lens 或上下文 popover。
3. 当前结构太复杂时，让用户确认后进入 Source/Split，并定位到对应 source range。
4. 如果当前阶段没有自然路径，记录为 UX 缺口，不用复杂 UI 假装已经解决。

这条原则会影响所有阶段:

- 普通文本不应该要求用户先打开源码。
- 数学公式可以先通过 source lens 或局部数学输入处理，不急着做完整公式 WYSIWYG。
- CeTZ/Fletcher/theorem/Touying 这类结构先保证能定位、选中、打开局部源码编辑，再考虑专用 UI。
- 复杂宏、未知包输出和跨文件结构可以进入 Source/Split 显式源码编辑面，但必须低打扰、可理解、能定位到 provider-backed range。

## 三种核心模式

### Document mode

默认模式。用户主要在渲染后的文档上工作。

应该支持:

- 点击普通文本放置 caret。
- 选择文本、数学公式、图形或块。
- 扩大/缩小选区，看到范围变化。
- 直接输入普通文本、标题、列表、inline math。
- 输入 `== Title` 这类 Typst 标题语法时，应该能按直觉变成对应标题。
- 复制、剪切、粘贴、删除当前 source range。
- 对复杂内容打开贴近当前位置的 source lens。
- 编译失败时保留上一版成功预览。

Document mode 不应该让用户感觉自己在编辑一张静态图片。它必须有稳定光标、选区、输入反馈、撤销重做和错误反馈。中文输入法、IME composition 和其它组合输入必须被当成基础写作体验处理，不能丢字、乱提交或跳光标。

### Source mode

源码编辑模式。用于:

- 长脚本。
- 模板。
- 批量修改。
- 复杂宏。
- 编译错误排查。
- 用户明确想写源码的时候。

Source mode 可以允许临时不可编译草稿，但必须清楚显示错误，并保留上一版成功预览。它不是失败后的惩罚路径，也不是 Document mode 缺能力时的万能借口。

### Split mode

源码和渲染结果并排或上下显示。用于:

- 理解源码和文档的对应关系。
- 调试。
- 处理复杂结构。
- 同步滚动。
- 同步选区。
- 从渲染点定位到源码，再修改源码。

Split mode 要帮助用户理解 source/doc 关系，而不是把整个应用变成 IDE。默认布局是左源码、右预览；上下布局可以后续作为窄屏或偏好设置处理。Document mode 仍然是默认体验。

## Document mode 的编辑模型

Document mode 必须维护“可渲染主状态”。

意思是:

- 主 workspace source 应该始终是最近一次可编译的版本。
- 用户正在输入的半截内容先留在局部 draft、source lens draft 或 Source/Split 草稿里。
- draft 可以实时尝试编译和预览。
- 只有 draft 编译成功，才能提交到主 workspace history。
- draft 编译失败时，不提交主 source；文档面保留上一版成功预览，并在局部显示错误。
- 还没有任何成功渲染时，界面没有“上一版成功预览”可保留；这时只能显示加载/进度或错误空状态，不能显示假的 source-backed 文档。

这样做是为了保证文档面始终有一版可点击、可高亮、可定位的渲染结果。

当前仓库已经实现第一版 Document 输入 draft/committed 切片、第一版 source lens live draft 和第一版 source lens 边缘定位: 普通 Document 编辑先留在 pending draft，source lens 输入先生成临时 preview patch，成功编译后才进入主 workspace/history；失败时旧 preview 仍保持可点击、可定位；靠右下的中英混排选区会让 lens 翻到选区左上并保持在页面内。完整模型还要继续补 Source/Split 草稿边界、更完整 source lens positioning/复杂块显式源码编辑面、局部错误展示和真实平台 IME/composition 全路径。

典型例子:

- 用户输入未闭合 inline math 时，当前半截内容先在 draft 中存在，不能直接破坏主 source。
- 用户在 source lens 中改 CeTZ 参数时，预览可以 debounce 更新，但只有确认后才形成 undo history 的事务边界。
- 用户在 Document mode 中触发不可安全表达的修改时，应该提示进入 Source/Split，而不是写入不可编译 source 后让文档面失效。

## Typst syntax marker 策略

Tylina 必须按 Typst 官方 syntax 的三种 mode 理解输入: Markup、math、code。Document mode 默认是 Markup mode，但不是所有特殊字符都应该打开 lens。

高层分类:

- `=`, `-`, `+`, `/`, `*`, `_`, inline raw 和 Enter 属于 Document 写作结构。它们应像 Typora/Markdown 编辑器一样直接在文档面给出 caret、样式 run、空结构编辑位和 Backspace/方向键反馈，不默认打开 source lens。
- Raw/code block 是块级源码对象: 普通 fenced block 优先在 Document 原位编辑代码正文，语言 tag 用轻量浮动编辑框；被 `show raw`、Codly、Zebraw 或 mmdr/Mermaid 转换后的输出按 source-backed block selection/lens 处理。
- `$`, `#`, `@` 属于 mode switch 或语义引用输入。它们容易产生暂时不完整或需要 completion/diagnostics 的 source，应优先进入自动 trigger lens。
- `<label>` 只在可附着对象、对象尾部或 selection 上作为轻量 label chip/lens；普通文本里的裸 `<` 默认是字面输入，不应被过度拦截。
- comment、set/show/import/let 等不可见或半不可见 source 需要通过 Invisible Parts Mode、source lens 或 Source/Split 找回和编辑，不能伪装成普通可见文本。
- `\` escape 是抑制 marker 的基础能力。用户输入 `\#`, `\$`, `\*`, `\_`, `\@`, `\<` 时，必须得到字面字符，而不是触发 code/math/style/reference/label。
- `_` 和 `-` 在 Typst identifier 中合法，因此 `snake_case`, `foo_bar`, `kebab-case`, `_name` 这类上下文不能误触发 emph 或 list。

完整规则见 `docs/agents/document-editing-model.md` 的 “Typst syntax modes 和内置 marker”。

## Source lens

Source lens 是 Document surface 下的一种上下文 editing surface，不只是选区旁边的源码按钮。SVG-first 架构下只规划 overlay lens 和 Source/Split 显式源码编辑面。Lens 不改变 SVG 页面布局，也不改写 Typst source 来制造临时空间。

它解决的问题是: 当 Tylina 对某个位置没有把握做纯 Document 直接编辑，或用户在 Document surface 上对非折叠 selection 明确按下裸 Enter 时，用一个贴近当前位置、克制、不打断阅读的局部输入面完成编辑。

第一版路线按三种入口推进:

- 自动 trigger lens: 用户在 Document mode 输入 `$`、`#`、`@` 等会创建结构化 source、切换 Typst mode 或需要语义补全的字符时，自动在 caret 附近打开单行 lens。`$` 初始化为 `$<caret>$`，`#` 初始化为 `#<caret>`，`@` 初始化为 `@<caret>` 并请求 reference/citation completion；对象或 selection 后输入 `<` 时可以打开 label chip/lens，普通文本里的裸 `<` 不触发 lens。触发字符不先写入 committed source，Document 保持触发前的成功 preview。用户继续输入，lens 实时编译预览；Enter/check 确认，Escape/x 取消。
- Enter-to-edit selection lens: 用户在 Document surface 上形成非折叠 selection 后，裸 Enter 打开 lens。它覆盖普通文本 selection、inline math、display math、CeTZ/Fletcher、figure、theorem body 或包输出等稳定 active range；普通文本 collapsed caret 下 Enter 仍是换行/新段落/列表续写，不打开 lens。需要用换行替换普通文本 selection 时使用 Shift+Enter。
- 选区小范围 lens: 对 label、数字、颜色、短字符串、短 inline math、单个函数参数，使用贴近选区的 HTML overlay。它可以出现在选区上方、下方或旁边，但不能挡住用户正在看的范围。
- 中等块 lens: 对 theorem body、display math、table cell/caption、短 table/figure、较小 CeTZ/Fletcher 调用，使用页面 overlay layer 或视口内最近可用位置。渲染块保持高亮或 dim，不改变 SVG 页面布局。
- Raw/code block lens: 对被 show rule/package 转换后不适合原位编辑的 raw block，打开贴近 block 的 source editor。Mermaid/mmdr 图形输出使用同一路径: 图是 rendered preview，source 是同一个 `mermaid` raw block。
- 大块或复杂结构: 对完整 CeTZ canvas、长 Fletcher diagram、长 theorem、长脚本、跨页或跨文件 range，给出低打扰提示或明确按钮，让用户确认后进入 Source/Split 编辑路径，并定位当前 source range。完整 Source/Split 同步体验未完成前，可以先打开简化 source panel。

Source lens 的基本行为:

- 自动 lens 应由输入上下文触发，不要求用户先选中再点按钮。
- `$` / `#` / `@` 这类触发字符进入 lens-local draft，不先污染 committed source，也不让主 Document preview 进入坏编译状态；label lens 的 `<...>` draft 同理，但普通 `<` 仍是普通文本输入。
- 点击和方向键移动都先解析为 Document target: 可直接编辑文本显示 caret；非折叠文本范围或结构对象显示 selection；任意稳定 selection 的裸 Enter 进入 selection lens。
- 打开时保留当前 caret/selection 的可解释锚点，lens 自己拥有输入焦点，避免双光标。
- Lens 必须避开当前 active edit range，不能遮挡正在编辑的公式、文字或块。
- 编辑内容只覆盖当前 source range 或当前自动 lens 创建的 logical insertion range。
- 输入时生成临时 text patch，并 debounce 编译和渲染，让用户实时看到预览变化。
- 实时预览不等于立即确认事务。提交只是确认本次 lens 编辑并写入 undo history 的事务边界。
- 有错误时保留上一次成功渲染结果，lens 留在原处显示局部错误，不把用户带到全局错误面板。
- 无错误时实时更新 SVG。
- 单行 inline lens 中 Enter 或极轻 check icon 确认，Escape 或 x icon 取消。Focus 离开 lens 或点击其它位置时执行 finish: 最新 draft 编译成功则确认，失败则取消；pending 时不能用旧成功结果误提交。当前第一版已经把 blur finish intent 接到统一 commit/cancel/pending guard，并通过真实 Electron/CDP 验证鼠标外部点击会让成功 draft 提交、失败 draft 取消；还缺把外部点击的新 Document hit 和 finish 合并为一个稳定事务。Lens 内 Cmd+Enter 不是确认，而是向下插入新行并把 lens caret 跳到新行；Shift+Enter 也输入换行，因为普通 Enter 已经保留给确认。
- Lens 内普通方向键先在 lens source editor 中移动 caret/selection；当 caret/selection 已经处于 lens 边界并继续向外移动时，Left/Right/Up/Down 可以切回相邻 Document target。这个离开动作等价于 lens 失焦 finish: 最新 draft 编译成功则确认并回到相邻 caret/selection，编译失败则按 Escape 取消并恢复打开 lens 前的 Document 状态；pending 时不能用旧成功结果误提交。当前第一版只完成 collapsed boundary arrow 的 finish intent，还没有实现离开后相邻 Document target 选择。
- Inline math lens 应像一行贴近公式的 source 输入，例如 `$x + y$`，视觉上克制，不带多余 chrome。Check/x 只作为两个小圆形浮动 icon，不形成重 toolbar。
- Code/script trigger lens 应像一行轻量 source 输入，例如 `#<caret>`；若输入扩展为多行 `set`、`show`、`let`、`import` 或函数调用，再自然变成多行 lens。
- 普通 raw/code block 不应默认弹 lens；它有自己的 Document code block surface。语言 tag 是独立 chip/浮动编辑框，代码正文是块内可编辑文本。
- Codly/Zebraw 的行号、语言 tab、highlight 等是装饰；能保留 raw line/column mapping 时允许原位编辑代码正文，否则退到 raw block selection -> lens/Source。
- Mermaid-like 体验通过 Typst raw/show-rule 语义实现，例如 `show raw.where(block: true, lang: "mermaid")` 调 mmdr 渲染；点击图形选中 raw block，Enter 打开 Mermaid source lens，实时预览仍走真实 Typst 编译。
- 多行 lens 按内容行数自适应高度，超过最大行数后才显示内部滚动条。
- 用户可以临时拖动 lens 避开内容；拖动只影响当前 editing session，不进入 source/history。
- Lens 内 source caret/selection 与 rendered preview caret/selection 的同步要基于 provider/draft mapping。点击或拖选 rendered math preview 时，应能回到 lens 内对应 source offset/range。
- Split/Source 中不需要额外 lens 按钮；左侧 source editor 本身也是当前 active edit range 的 editing surface，负责浅高亮并滚入对应 range。若当前输入焦点仍在 Split 右侧 Document surface，裸 Enter 仍按 Document surface 规则打开 selection lens，不能把 selection 当作普通换行替换。

当前第一版 source lens 已从 commit-only 推进到 live draft，并开始从 textarea 迁到 Monaco source surface: 它通过 Document selection overlay 旁的小按钮打开局部 editor，输入时生成临时 preview patch，并用 debounce 触发真实 Typst/Tinymist 编译；成功预览会更新 SVG，但 committed source revision 和 undo history 不会前进；失败时保留上一版成功预览，并只在 lens 内显示局部错误；提交后才形成 source patch history 事务，Escape 取消会恢复原 source 和 preview。第一版边缘定位会根据 selection box 在页面右边缘和下边缘翻转，已用中英混排 `右下中文 English lens` 做真实窗口截图验证。当前还完成了 `$` / `#` / `@` 的第一版自动 trigger lens，以及 heading 尾部 collapsed caret `<label>` 的第一版 provider trigger: 触发字符进入 lens-local draft ` <_>` 并选中 `_`，不先污染 committed source，失败只局部显示；真实窗口已验证 SVG 正文不出现可见 placeholder。当前 Monaco lens 切片共享 Tinymist TextMate grammar/theme，并能把 lens-local offset/range 映射到完整 draft document 后请求真实 Tinymist completion/commit characters、hover、signature help、documentHighlight、documentLink、documentColor、colorPresentation、局部 diagnostics marker、full/delta semantic tokens 和 inlay hints；inlay hints 有第一版只复用真实 Tinymist 结果的 stale cache。这个实现仍只是 lens 机制的早期切片，还没有最终 label chip/lens、figure/display math/theorem/package 输出 label target 矩阵、最终单行 inline 形态、Tinymist 侧 range semantic tokens 支持、完整 inlay refresh/真实窗口闪烁验收、颜色 picker 真实 UX、rendered preview 点击同步、完整 positioning 策略或复杂块显式源码编辑面。

Source lens 不应该做的事:

- 不修改 SVG 页面布局。
- 不把 SVG DOM 当成可编辑文本。
- 不在大块复杂结构上强塞一个巨大浮层。
- 不自动把用户扔进 Source/Split。
- 不在 provider 不可用时假装知道 source range。
- 不把 lens 按钮作为主路径；主路径应是 caret/selection target、Enter-to-edit 和 Split/Source editor surface。
- 不规划 document-flow embedded lens，也不把同一页 SVG 切成上下两张图再把 lens 插进中间。这类方案实现复杂、容易破坏阅读连续性，当前不进入路线图。

## Active edit range 和 source editor

Tylina 后续需要把“当前编辑区块”和“当前编辑表面”拆开:

- Document target: 点击或方向键移动后得到的目标，决定显示 caret 还是 selection。
- Active edit range: 当前准备编辑的 source-backed range，包含 file path、source range、semantic kind 和 rendered boxes。
- Editing surface: 真正接收输入的位置，可以是 Document direct edit、Document lens、Split source editor 或 Invisible Parts/code-area source editor；Source-only 不再作为用户可切换产品模式。

这样同一个结构在不同模式下行为一致:

- Document-only 点击普通文本: 显示 caret 并直接输入。
- Document-only 普通文本 caret 下按 Enter: 换行、新段落或列表续写，不打开 lens。
- Document-only 普通文本 caret 下 Shift+Enter 也是输入换行；普通文本 selection 下裸 Enter 打开 selection lens，Shift+Enter 用一个换行替换当前选区内容。Cmd+Enter 在 caret 或普通文本 selection 下向下插入新行并把 caret 跳到新行。
- Document-only 点击公式或 CeTZ/Fletcher/package block: 显示 selection；按裸 Enter 打开 lens。
- Document-only 点击 table cell、figure caption、theorem/showybox/Touying body 内可定位普通文本: 显示 text caret 并直接编辑；双击、selection ladder、非 Option 的扩选快捷键或点击非文本装饰区域才扩大到 cell/caption/body/container selection。
- Split 点击同一个结构: Document 侧显示 selection，Source 侧滚到并浅高亮对应 source range；用户点击左侧 Source 后直接在 Source 侧编辑，若焦点仍在右侧 Document surface，裸 Enter 打开 selection lens。
- Split 左侧或 lens/code-area 的 source editor 获焦时移动 source caret 或 selection: Document preview 尽力同步显示 caret/selection；这不恢复 Source-only 用户模式。

Source editor 不应长期停留在 textarea。当前左侧 Source/Split 已有第一版 Monaco surface，能承接源码文本、URI、selection/caret 和 change 事件，但它还没有成为完整 source editor/LSP bridge。后续需要能承接 active edit range、浅高亮 range、稳定处理中文/IME、把 selection/caret 同步回 Document，并复用 Tinymist language service。实现选择默认按 Monaco + Tinymist LSP / language-service bridge 推进；只有 Monaco spike 证明在 Electron、IME、局部 lens editor 或 Tinymist LSP transport 上有明确硬阻碍时，才回头评估其它 code editor。

LSP 能力的目标:

- Source/Split 和 lens 共用一套 source editor/LSP bridge。
- 最小优先级是 diagnostics、completion、hover、signatureHelp、documentHighlight、definition、references、document symbols、selection ranges、code action、semantic tokens full/delta、rename、formatting 和 inlayHint 的真实通道；rename 第一版只承诺 `prepareRename` 和 WorkspaceEdit text edits 通道，formatting 第一版只承诺 document/range formatting request 和 TextEdit 映射通道，signatureHelp 第一版只承诺 Source/Split 内真实 `textDocument/signatureHelp` 通道和 Monaco 映射，documentHighlight 第一版只承诺真实 `textDocument/documentHighlight` 通道和 Monaco 映射，code action 第一版只承诺 action request、resolve request 和可审计 text edit 映射通道，inlayHint 第一版只承诺真实 `textDocument/inlayHint` 通道和 Monaco 映射，semantic tokens 第一版只承诺 full/delta request 和 Monaco data/edit 映射；当前真实 smoke 只验证 Tinymist loop/break 相关高亮、简单函数调用参数提示和 `didChange` 后的 semantic token delta response，不代表变量引用高亮、复杂 inlay hints、formatter 质量/配置、resource rename、复杂 code action edit、Document selection ladder 集成、lens 内参数提示 UX 和语义高亮质量后续进入。`textDocument/semanticTokens/range` 当前在本地 Tinymist smoke 中返回 `method not found`，因此不能声明或注册 range semantic token provider，除非后续 Tinymist 侧确认支持。
- Lens 如果只编辑局部 range，也必须把 lens-local offset 映射回 workspace file path/source offset，再请求 Tinymist completion/hover/definition/references/diagnostics。
- Diagnostics 在 Source/Split 中可以是轻量 underline/gutter，在 Document-only/lens 中必须贴近当前 editing surface；无错误时不显示常驻 diagnostics/status。

## Invisible parts

Document mode 默认只在 visible parts 之间导航和编辑。`#set`、`#show`、`#let`、imports、comments、metadata、pagebreak 和其它没有 rendered boxes 的 source range，不参与普通 caret 移动，也不在页面里伪造光标。

Invisible Parts Mode 是临时展开这些源码的写作工具层。它要能显示所有 invisible parts，但不能把不可见源码伪装成正文，也不能把页内局部脚本一次性铺满成笨重编辑框:

- Option/Alt 单击切换显示/隐藏 invisible parts。
- Option/Alt 快速双击可以作为 Document / Source / Split 切换的 power gesture。
- 如果快捷键冲突，迁走其它快捷键。Selection ladder 不占用 Option/Alt；当前扩选键盘入口已迁到 Primary+Shift+ArrowUp（macOS 为 `Cmd+Shift+ArrowUp`，其它平台通常为 `Ctrl+Shift+ArrowUp`），缩选键盘入口为 Primary+Shift+ArrowDown（macOS 为 `Cmd+Shift+ArrowDown`，其它平台通常为 `Ctrl+Shift+ArrowDown`）；后续仍要补可发现入口和可配置组合。
- 需要保留可点击 UI 入口，不能只有 Option/Alt。
- Left/Right/Up/Down 或 Backspace/Delete 从 visible target 边界遇到 invisible segment 时，也应把该 segment 显示为 page-between strip 或页内 source lens-like editor；这不是 fake caret，而是明确的 source-backed editing target。
- Option/Alt 展开时，document/page prefix strip、page-between strip、document suffix 或 global scripts strip 直接显示为轻量 source code area。
- Option/Alt 展开时，页内 `#set`、局部 `#let`、comment 等如果能归属到某个 visible block/caret 附近，显示为克制的半透明 affordance、chip 或区域；点击后才打开靠近相关内容的 source lens-like editor，不强行放到两页之间。

Invisible parts 的位置由 provider 根据 source order 和 visible rendered source ranges 计算:

- 第一个 visible range 前的 invisible gap 显示在 document/page 开头的 prefix code area；即使为空，也可显示一个可编辑 prefix strip 用来写 `set` / `show` / `let`。
- 两个 visible ranges 之间的 invisible gap 如果跨 page，显示在页面之间的 page-between code area；如果仍在同一页正文内部，则优先用靠近相关 block 的 source lens-like editor 或同页 block 间轻量 strip。
- `#pagebreak(...)` 这类分页相关 invisible segment 优先显示在两页之间的 page-between code area。
- 最后一个 visible range 后的 invisible gap 显示为 suffix。
- 相邻 invisible semantic targets 中间只有普通换行或空白时归为同一个 segment；中间有空行时才切成多个 segment。
- 无法可靠归属的全局定义进入 document prefix 或 global scripts 区域，不能假装只影响局部内容。

Invisible strip 显示 source 行号；行号不连续时用轻微间隔区分。它是 source editor surface 的轻量形态，应复用 LSP/completion/hover/diagnostics 和 source patch history。聚焦 invisible strip 时可以轻量高亮它影响或关联的 rendered range，但普通点击 visible text 仍默认编辑 visible text。页内 invisible affordance 只负责暴露“这里有不可见源码”和打开 lens，不直接承载长源码编辑。Invisible strip / 页内 source lens-like editor 内部的方向键先移动源码 caret/selection；如果 caret/selection 已在边界并继续向外移动，就按 lens 失焦 finish 规则离开: 最新 draft 编译成功则确认并进入相邻 Document target，失败则取消并恢复打开前的 Document 状态，pending 时不能用旧成功结果误提交。

## Selection ladder

Selection ladder 是“逐级扩大选区”的思路。用户点击后，不只得到一个点，还可以得到从小到大的可编辑 source range 候选。

例子:

- 普通文本: caret -> word -> inline content -> paragraph -> section。
- 数学公式: symbol -> subexpression -> inline math -> block math。
- Raw/code: character -> token/word -> line -> raw text body -> raw block -> wrapper/show-rule/package call。
- Table/figure: cell/caption text -> cell/caption content -> row/column/body -> table/figure call。
- CeTZ/Fletcher: label/literal -> argument -> call/edge/node -> diagram -> figure。
- theorem/theorion: 当前文本 -> paragraph -> theorem body -> theorem block。
- Touying: 当前文本 -> slide content -> slide -> section。

原则:

- 每次扩选只扩大一层。
- 每次扩选都要有可见范围变化。
- 鼠标、键盘和上下文菜单应该共用同一套选区逻辑。
- 键盘扩选要有自然入口，但不能把快捷键变成唯一入口。
- 默认不显示常驻 breadcrumb。
- 扩选时可以短暂显示很小的 selection label，但不能成为常驻 chrome。
- 如果某类结构的扩选不自然，就记录为 UX 缺口，不要用复杂 UI 硬补。

Selection ladder 的用户体验要求:

- 用户必须能看见当前操作范围。
- 从 word 到 paragraph、从 cell text 到 table、从 caption text 到 figure、从 argument 到 draw call、从 theorem body 到 theorem block，边界变化必须可感知。
- 复制、剪切、粘贴、删除、source lens 都作用于当前 selected source range。
- 如果 provider 只能返回较粗范围，就显示较粗范围，不伪造更细范围。
- 如果当前结构无法可靠映射，就不要伪造更细 target；只有 provider 能证明最近可靠 source range 时才显示 coarse selection 或进入 Source/Split 显式源码编辑面。

当前第一版 selection ladder 只证明 provider -> sidecar -> TS -> Electron -> Document overlay 这条链路成立。它复用 Typst `LinkedNode` parent range，先覆盖中英混排文本从词到段落范围的扩选。当前还接入了第一版 Primary+Shift+ArrowDown 缩选: UI 保存 provider-backed ladder 历史，缩选回到上一层已验证 source range，不从 SVG/DOM 或源码文本猜测更小范围。当前还接入了第一版 Document Shift+Left/Right、source line/column 版 Shift+Up/Down、Shift+Click 文本选区、double-click 文本选词和第一版 mouse drag selection: 已有 caret 时，左右扩选会生成 source-backed range，上下扩选会按当前 source 行列移动 focus；Shift+Click 会从现有 anchor 扩到点击处 provider focus range；双击会从 provider hit 落到 source 后选择 identifier-like run 或连续 CJK run；鼠标拖选会用 provider page point -> source range 合成同文件 range，pointermove 阶段已有第一版实时 provider-backed 高亮反馈；这些路径都通过 provider source range -> rendered selection boxes 显示高亮，并同步到 Source mode。真正视觉行 Shift+Up/Down、跨页/跨文件拖选、拖动自动滚动、鼠标三击、上下文菜单、数学/图形/包输出的细粒度候选还没有完成。

Selection ladder 是当前优先方案，不是不可修改的产品承诺。如果真实样例、用户测试或实现复杂度证明它不自然，可以重新评估替代方案，例如显式块选择模式、source lens 优先、局部结构菜单或按内容类型定制选择交互。替代方案必须保留同一个核心目标: 用户能自然看见当前操作范围，并能可靠复制、剪切、粘贴、删除和撤销源码块。

## 第三方包体验目标

Tylina 不需要在 Core MVP 里把每个包都做成专用编辑器。包支持先按层级推进。

包输出的基础支持层级:

- Level 0: 能编译和渲染。
- Level 1: 能点击包输出并得到 provider-backed source target；如果只能定位粗 range，必须明确显示 coarse selection 或进入显式源码编辑面。
- Level 2: 能显示选区或 outline，让用户知道当前范围。
- Level 3: 能打开局部 source lens 修改包调用、literal 或参数。
- Level 4: 有少量通用 inline controls，例如颜色、数字、label。
- Level 5: 针对高价值包做专用交互。

Core MVP 的包支持目标到 Level 3。Level 4 和 Level 5 后置。

注意: Level 3 是目标，不是当前状态。当前 showybox、CeTZ、cetz-plot、Lilaq、Fletcher、Theorion、Touying 的最小 fixture 和 source lens 纵向切片只能算“已有证据”: 它们证明真实编译、部分 source mapping、selection boxes、selection ladder、pageIndex 隔离或局部 lens live preview 的方向成立。它们不能被写成完整 CeTZ/Fletcher/Touying/theorem package UX 已完成，也不能替代每个包各自的 Document target、active edit range、lens/显式源码编辑面、commit/undo、错误恢复和真实窗口验收。

优先真实样例:

- CeTZ。
- cetz-plot。
- Fletcher。
- theorem/theorion。
- Touying。
- showybox/Lilaq 等常见块结构。

fixture 选择优先从 `local/github/compiled` 和 `local/github/compiled-typst/generated` 开始。`compiled-typst/generated` 已经有 `native`、`cetz`、`cetz-plot`、`fletcher`、`lilaq`、`showybox`、`theorems`、`touying` 等分类，适合作为小型 fixture 候选入口。当前已参考 CeTZ、cetz-plot、Lilaq、Fletcher、theorems 和 Touying 生成样例压缩出中英混合最小 package fixture；后续继续补更多跨元素 package range。不要整批复制大语料，不要为了测试把真实样例改到失真。每个 fixture 都要说明覆盖什么 UX 场景。

modern-nju-thesis 可以作为后续大型真实模板 fixture 候选，但必须精简和去外部依赖后再纳入。它适合覆盖 import/package template、`documentclass` 解构、`#show` rule 切换、cover/abstract/outline、mainmatter/appendix、twoside pagebreak、inline/display math、table/figure 等 invisible/visible 混合场景。纳入 fixture 时应移除或替换图片、bib 和字体安装依赖，不能要求测试环境安装 FangZheng 字体、提供 `ref.bib` 或提供 `images/nju-emblem.svg`。

## 错误体验

错误处理要符合写作体验，而不是 IDE 噪音。

- 无错误时不显示常驻错误面板。
- 有错误时显示轻量、明确、可定位的提示。
- 编译失败时保留上一版成功预览。
- 不自动切换模式。
- 如果 Document mode 无法安全处理，询问用户是否进入 Split/Source。
- Source mode、Split mode 和 source lens 可以持有不可编译草稿，但要显示错误并保留上一版成功渲染。
- 旧预览不能映射到新坏源码。

最后一点很重要: 如果源码已经变了但编译失败，屏幕上的旧预览只对应旧源码。点击旧预览不能假装定位到新源码。

## 当前技术路线

主线:

```text
Electron Web UI
  -> 文档交互层
  -> Typst/Tinymist-aware source/doc provider
  -> native sidecar、typst.ts adapter 或等价本地后端
```

目前不需要过早决定所有协议细节。先坚持几件事:

- provider 必须能基于 page coordinate 返回真实源码位置。
- provider 必须保留或访问当前成功编译的 Typst document/frame，或提供等价的 source/doc mapping 能力。
- provider 必须能处理 diagnostics、memory files、多文件、资源和包。
- UI 不能直接猜 source range。
- 测试 provider 只能用于 UI contract 测试，不能作为真实功能完成标准。

后续可以再决定:

- sidecar 直接依赖 Tinymist crates，还是先调用 Tinymist binary/LSP。
- SVG 由 sidecar 产出，还是前端继续用 typst.ts renderer。
- Monaco source editor 与 Tinymist LSP / language-service bridge 的具体 transport、model 生命周期和 workspace URI 细节。
- WASM provider 是否值得重新评估。

当前最重要的技术边界:

```text
rendered hit
  = page index
  + page-space coordinate
  + page size / page offset
  + render generation
  + source revision

source range
  = 只能由 Typst/Tinymist-aware provider 返回
```

rendered hit 不能包含 visible text、SVG `textContent`、DOM 顺序、DOM text index 或重复文本匹配结果。

SVG `data-span`、debug span、renderer element path 或 renderer session query 可以作为调研对象，但不能在没有验证真实 Typst frame/span 语义前被当成完成标准。旧会话里已经验证过: 仅靠当前 SVG 输出拿不到足够可靠的普通文本 caret/source range。

## 核心能力边界

这一节只写目标能力和边界，不提前固定具体 API。实现时可以调整命名、模块和协议，但不能绕过这些责任。

### Workspace

Workspace 是 Tylina 的真实工作对象，不是单个 textarea 字符串。

必须覆盖:

- workspace root。
- main file。
- `.typ` 文件。
- 图片、数据、bib、字体和其它资源。
- `sys.inputs`。
- `@preview` package cache。
- diagnostics。
- source revision 和 render generation。
- selection、view state 和 undo history。

Workspace UI 不是把 IDE explorer 固定在左边。默认仍是 Document-first，Document-only 应尽量清爽；侧栏开关的主入口放在右上角，不在左侧常驻额外展开按钮或重复入口。侧栏展开后第一层应是 Workspaces/Recent 区域，显示最近打开过的项目文件夹、单独打开的 `.typ` 文件和 Tylina 草稿，并提供打开文件、打开文件夹、新建草稿的入口。只有进入真实 workspace/project 后，才显示该 workspace 下的轻量 file tree；单击 `.typ` 可以打开到 Source/Split 源码编辑面，双击 `.typ` 才切换当前 main file。最近列表、draft autosave/recovery、真实文件保存和 project/workspace collection 的持久化位置必须显式设计，便于用户或后续 agent 审计和删除，不能藏成不可维护的隐式缓存。

所有编辑动作最终都生成 source patch 或 resource patch。Document mode、Source mode、Split mode、source lens 和后续 AI patch 都必须写入同一套 workspace/history，不维护第二份 canonical document model。

### Compiler / Renderer

编译和渲染是两个边界清楚的服务:

```text
workspace source/resources
  -> compile
  -> render artifact
  -> SVG pages + page metadata
  -> UI hit/selection/lens layer
```

当前独立仓库已经具备第一版真实 Typst compile/render: Electron renderer 使用 sidecar 返回的真实 SVG pages，long-lived `tylina-tinymist --serve` session 会复用 workspace/world/cache，并通过 memory files 让 source/resource 更新参与下一次编译。这个事实不能被旧 roadmap 表述覆盖；未完成的是 packaged native sidecar、完整 workspace UX、完整 diagnostics 和更细的编辑体验。

实现阶段要保持这些原则:

- source 变化才触发重新编译，不做定时刷新。
- 编译成功产生新的 render generation。
- 编译失败保留上一版成功 SVG 和对应 source revision。
- render result 要暴露 page index、page size、page offset 等后续 provider 需要的坐标信息。
- renderer session、element path、visual bound 可以帮助定位和锚定 UI，但不能替代 Typst/Tinymist-aware source mapping。
- Canvas 可以作为缩略图或性能备用路径，不作为早期主编辑面。
- UI 不直接绑定某个 backend；typst.ts renderer、Tinymist sidecar 或其它后端都应该通过服务边界进入。

### Document Intelligence Provider

Document Intelligence Provider 是 UI 和 Typst 语义之间的唯一桥。

它至少要负责:

- rendered point -> source caret/range。
- source range -> rendered position，用于 Source/Split 同步和 source lens 锚定。
- diagnostics。
- document symbols / semantic tokens 等语言信息。
- memory files / workspace file updates。
- selection ladder candidates。

它可以由 Tinymist crates、Tinymist binary/LSP、typst.ts adapter、native sidecar 或后续 WASM provider 实现。App 不应该知道 provider 内部如何拿 world/frame/span，也不应该直接猜 source range。

Phase 3/4 最关键的 provider 路线是:

```text
page coordinate
  -> current successful Typst document/frame/world
  -> Typst/Tinymist-style hit test
  -> Span + offset
  -> file/range
  -> UI caret/selection/lens
```

普通文本要达到 glyph/span offset 级别；只返回“点到了某个 SVG text 元素”不够。

### Editing / History

编辑能力分三层递进:

1. Inline editing: 段落、标题、列表项、短文本、短数学公式。
2. Source lens editing: 复杂表达式、脚本块、函数调用、show/set/import、未知包调用。
3. Contextual property editing: 能可靠识别的数字、字符串、颜色、坐标 tuple、数组和 named arguments。

上下文属性编辑必须回写 Typst source，不能直接修改 SVG。拖拽、浮层控件、AI patch、Source mode 修改和 source lens 提交，都应该成为可撤销事务。

History 需要覆盖:

- source patch。
- resource patch。
- source lens 提交。
- selection 变化。
- mode/view state。
- undo/redo 后的 caret、selection 和 scroll 恢复。

不要求第一阶段一次实现完整 history，但早期 source patch 和 provider contract 不应阻碍后续统一 history。

## 验证策略

Tylina 从第一天开始建设测试体系。目标不是追求测试数量，而是保证核心链路真实可用: 编译、渲染、点击定位、输入编辑、source patch、模式切换、错误恢复和清爽 UI。

验证层级:

- 单元测试: source patch、draft/committed 分层、provider contract、stale render。
- 组件测试: Document/Source/Split 状态、source lens 行为、selection ladder 状态。
- E2E / 真实浏览器测试: 点击、输入、扩选、删除、undo、source lens 实时预览、错误恢复。
- 真实渲染查看: 不能只看测试通过，要打开实际窗口或用 Playwright 截图确认文字、选区、浮层、页面间隔、模式按钮和错误提示没有遮挡。
- fixture 回归: 使用最小真实 Typst 样例覆盖文本、数学、多文件、包输出和 Touying。

测试钩子要求:

- 提供稳定 `data-testid`，但产品 UI 不为了测试显示额外说明文字。
- 提供稳定渲染完成事件，例如 `tylina:rendered` 或等价事件。
- test mode 可以暴露 active mode、compile status、render generation、source revision、selected source range、selection ladder candidates、current main file、page metadata。
- 点击定位测试消费结构化 range，不通过解析 UI 文本判断 source range。
- fixture 使用固定字体或可控字体加载，降低截图抖动。

阶段完成不能只靠单元测试。每个涉及用户体验的阶段至少要有一个真实渲染查看路径，并记录实际观察结论。

关键回归:

- rendered hit 不包含可见文本。
- provider 不可用时不伪造 range。
- source revision 与 render generation 不匹配时不能映射。
- 编译失败时保留上一版成功预览。
- 无错误时界面清爽，不出现常驻 diagnostics/status 噪音。
- source lens 错误留在 lens 附近，不把用户带到全局错误页。
- Document/Source/Split 切换后 selection 和 scroll 不乱跳。
- Split mode 截图中必须是左源码、右预览，除非后续明确做了响应式例外。
- Document mode 页面外部不能出现明显卡片边框、厚阴影或大面积外边距。

## 阶段路线

这些 Phase 是能力轨道，不是严格瀑布，也不是要求所有轨道强行并行。推进顺序应该按最自然的依赖关系来: 能独立验证的前置边界先做；但和前置边界强相关、必须接进来才能暴露问题的后续体验，要作为最小纵向切片一起验证。

需要区分两件事:

- 可以尽早尝试: Document mode 的光标显示、普通文本输入、Enter 创建新行并继续编辑、Backspace/Delete、paste、IME/composition、undo/redo、caret/selection/scroll 稳定性。
- 不能提前宣称完成: 普通文本 click-to-source、真实 caret source range、source patch 提交和 Document mode 完整输入闭环，最终必须通过真实 Typst/Tinymist-aware provider 验证，不能用 SVG 文本、DOM 文本或测试 provider 冒充。

也就是说，Document mode 基础写作体验是早期主线，不是后期附属功能；但它的真实完成标准仍然要回到 source-backed WYSIWYG。

很多前置问题只有在尝试相关后续用户功能时才会暴露。比如真正做光标、输入、Enter 换行、source lens 实时预览、选区删除和 undo 时，才会发现 provider range、draft/committed source、history、render generation 或错误恢复哪里不够。因此路线推进应该是“自然顺序 + 相关纵向切片 + 回填前置能力”:

1. 先找当前最自然、最小、最相关的用户操作。
2. 遇到前置能力不足时，回到 provider、workspace、history、compile/render 边界补能力。
3. 再回到同一个用户操作，用测试和真实渲染查看确认问题被解决。

不要为了把某个 Phase 勾完而长期不碰真实编辑体验，也不要为了“同步推进”去做暂时无关的后置功能。后续功能如果能在 scaffold 下动起来，只能说明它帮助暴露和验证了路径，不能宣称它已经达到真实完成标准。

### Phase 0: 独立仓库和桌面壳

状态: 已完成。

已有:

- 独立 git repo。
- pnpm workspace。
- Electron + Vite + React 桌面应用。
- 初始 Document/Source/Split scaffold。
- agent docs。
- `local/` 参考仓库区已加入忽略。

验收:

- `pnpm install` 可用。
- `pnpm typecheck` 通过。
- `pnpm build` 通过。
- 桌面窗口可启动 smoke。
- docs 记录当前仓库真实状态，不把旧原型能力算成当前能力。

### Phase 1: 测试栈和文档智能边界

目标: 先建立 UI 和后端之间的清晰边界，避免 UI 后续偷猜源码。

重点:

- 补最小 TypeScript 测试栈。
- rendered hit 只包含页号、页内坐标、渲染版本等信息。
- source range 只能来自 provider。
- 没有 provider 时，UI 只能显示“当前不能定位”，不能伪造 range。
- stale render 要作为一等状态处理。
- 当前 scaffold preview 要明确标注为 scaffold，不是真实 Typst 能力。
- 初始 loading / provider initializing / first render pending 要作为一等状态处理，不能用 scaffold preview 或假正文占位。

验收:

- 有测试证明 rendered hit 不包含 visible text、`textContent`、DOM text index。
- 有测试证明 source revision 与 render generation 不一致时不调用 source mapping。
- 有测试证明 provider 缺失时不启用假编辑、不伪造 source range。
- 有测试证明 first render pending 时显示加载/进度状态，Document 点击、键盘编辑和 source mapping 都不可用。
- `backend-readiness.md` 更新当前仓库真实能力。
- `pnpm typecheck`、`pnpm build` 和测试通过。

### Phase 2: 真实 Typst 编译和渲染

目标: 当前 Electron UI 不再只是 scaffold preview，而是真实 Typst 预览。

重点:

- 接入真实 Typst 编译。
- 接入真实 Typst 渲染。
- source 修改能重新编译和渲染。
- 记录 page metadata，支持后续点击定位。
- 记录 source revision / render generation。
- 编译失败保留上一版成功预览。
- 第一次成功渲染前显示真实 loading/progress/skeleton；没有成功预览时的编译失败显示错误空状态或修正入口。
- 无错误时 UI 保持清爽。

验收:

- 最小 Typst 文档能真实编译并渲染。
- 修改 source 后预览更新。
- 编译失败时旧预览保留，错误轻量显示。
- 启动或打开项目时，在 first render 完成前不会显示假 document placeholder；first render 失败时不会回退到 scaffold 预览。
- 有真实渲染 smoke，不能只靠静态 scaffold。
- 记录本阶段选择的编译/渲染路线和限制。

### Phase 3: Tinymist/Typst 风格 provider spike

目标: 验证 page coordinate -> source range 这条链路。

重点:

- 深入 Tinymist preview 点击跳源码链路。
- 深入 Typst `jump_from_click` / `jump_from_cursor` 语义。
- 决定第一条最小落地路线: 直接复用 Typst/Tinymist 代码，还是先用 Tinymist binary/LSP 方式验证。
- 给定一个简单 Typst 文件，能编译。
- 给定 page/x/y，能返回对应源码范围。
- 普通文本位置要接近 Typst/Tinymist 的 glyph/span offset 逻辑。
- 编译失败时保留上一版成功结果和 diagnostics。

验收:

- 标题、普通段落、inline math 至少有最小 click-to-source 成功样例。
- provider 返回结构化 source range，不返回 SVG text match。
- provider 不可用时不伪造 range。
- stale render 不映射。
- 文档记录遇到的真实限制，不把猜测写成结论。

### Phase 4: Click-to-source 和 caret

目标: 用户能点击渲染后的普通文本并得到可靠 caret。

Phase 4 可以和 Phase 3/5 同步推进。早期可以先做 caret overlay、selection state、键盘输入通道和 UI contract 测试；这些尝试要明确标注为 scaffold/prototype。普通文本 caret 的真实完成标准仍然是 provider 返回可靠 source range，不能用测试 provider 冒充真实 click-to-source 已完成。

重点:

- 标题、段落、数学公式能定位源码。
- caret 位置来自 provider，不来自 SVG 文本。
- caret 会闪烁，高度随当前位置 Typst text size 变化。
- 中文前后的 offset 必须按 JS UTF-16 和 Rust UTF-8 byte offset 明确转换。
- Source/Split 能同步定位。
- 点击后 caret/selection 在文档面可见。
- provider 返回较粗 range 时，UI 显示真实范围，不虚构更细 caret。
- 点击数学、图形或包输出这类结构对象时，优先显示真实 selection target，不为了看起来可编辑而猜 caret。

验收:

- 点击标题能定位源码。
- 点击普通段落能定位到可靠 caret/source range。
- 点击数学公式必须得到 provider-backed source target；如果只能定位粗 range，就显示明确 coarse selection 或进入显式源码编辑面，不能伪造细 caret。
- 点击可直接编辑文本显示 caret；点击结构对象显示 selection。
- 英文、中文、变字号文本都有 source offset -> rendered caret 测试。
- Source/Split 中能同步定位当前 source range。
- E2E 或等价真实渲染测试验证点击后 caret/selection 可见。

### Phase 5: Document mode 基础输入

目标: 普通写作操作可用。

Phase 5 是早期优先轨道。只要 Phase 1 的边界能防止 UI 偷猜源码、Phase 2/3 的真实后端还在推进中，就可以先做最小 Document mode 文本编辑循环，并用测试或 scaffold provider 验证交互形态。这个循环不能宣称真实 source mapping 已完成，但它必须尽早暴露光标、输入、换行、组合输入和撤销体验的问题。

当前第一版已经不再只是 scaffold 交互: 普通字符、Enter、Backspace、Delete、paste、单步 undo/redo、连续普通输入合并和第一版 compositionend commit 已经接到真实 Tinymist-backed preview，source 是唯一写入对象，输入后 caret 通过重新编译后的 source offset -> rendered positions 回到页面。当前也已经有第一版 Document draft/committed source 分层: draft 编译成功才 promote，失败保留上一版成功 preview/source revision/history。最近补上了第一版 Document input bridge: 页面点击后用隐藏 textarea 承接键盘、剪贴板和 IME composition，避免普通 Document surface 没有真实输入控件导致中文输入法无法进入；如果最终文本通过 textarea value 或 `InputEvent.data` 到达，也会写回 source 并真实重渲染。这个切片仍然缺真实平台 IME/composition 全路径、Typst 内置 marker 写作结构、selection/scroll 全路径稳定性和完整错误恢复，所以不能把它当成完整 Document mode 基础输入完成。`compositionend` 单测、CDP composition 和 CDP input event 只能证明基础事件路径，不代表真实输入法候选、preedit 和确认/取消流程可用。

重点:

- Document mode 的 draft / committed source 分层。
- 普通文本输入。
- 标题。
- 列表。
- 空标题、空列表、空术语项和连续空段落的 preview anchor / 占位 span 机制。
- Typst 内置 marker 的分层入口: `=`, `-`, `+`, `/`, `*`, `_`, inline raw、escape 属于 Document 写作结构；raw/code block 有 Document code block surface；`@` reference、可附着 `<label>`、comment/invisible source 按语义入口、chip、invisible strip 或 lens 处理，普通 `<` 仍按字面输入。
- inline math 的自动 lens 输入路径。
- Enter 创建新行，并让光标留在可继续输入的位置。
- Backspace、Delete、paste。
- IME/composition。
- 真实中文输入法路径，包含 preedit、候选确认/取消、回车/空格选词和 Backspace 改候选。
- draft 成功编译后才提交。
- 输入后 caret、selection、scroll 不乱跳。

验收:

- 普通文本可以从文档面点击后输入。
- 普通文本 collapsed caret 下 Enter 是换行、新段落或列表续写，不打开 lens。
- 空标题使用标题大小 caret，空列表/枚举使用列表正文列 caret，空术语项/连续空段落也都有可见编辑位；这些位置必须通过真实 preview anchor/span fixture 验证，不靠相邻内容长期猜坐标。
- Backspace/Delete 在空结构上执行可见结构退化或合并，不删除看不见的 anchor 字符，也不让 caret 消失。
- 标题、列表有最小可用路径；Document mode 输入 `$` 能自动进入 `$<caret>$` inline math lens，输入 `#` 能自动进入 `#<caret>` code/script lens，输入 `@` 能自动进入 `@<caret>` reference/citation lens，三者都不污染 committed source，也不让主 Document preview 进入坏编译状态；这不是“先把 marker 写进 Document source、等编译失败再回滚”，而是 lens-local draft。对象或 selection 后的 `<label>` 有轻量 chip/lens，普通 `<` 不误触发。
- Inline raw 能像加粗/斜体一样直接编辑；普通 fenced code block 能在 Document 原位编辑代码正文，语言 tag 通过轻量浮动编辑框修改。
- 中文输入法和组合输入不会丢字、乱提交或跳光标。
- 编译失败时保留上一版成功预览，并显示局部错误。
- undo/redo 能围绕 source patch 工作。
- 主 source 始终保持最近一次可编译状态，除非用户明确在 Source/Split 草稿中编辑。

### Phase 6: 选区和 source lens

目标: 用户能处理比单个 caret 更大的结构。

重点:

- selected source range state。
- Document target / active edit range / editing surface state。
- selection ladder candidates。
- 单击、双击、扩选、缩选共用同一套选区逻辑。
- 鼠标拖选 rendered 文本、Shift+Arrow 和 Shift+Click 选区。
- 每次扩选只扩大一层。
- 每次扩选都有可见范围变化。
- 复制、剪切、粘贴、删除当前 source range。
- 自动 trigger lens，包括 `$<caret>$` inline math、`#<caret>` code/script、`@<caret>` reference/citation，以及可附着对象上的 label chip/lens。
- Raw/code block selection 和 lens，包括 Codly/Zebraw 装饰 code block，以及 Mermaid/mmdr 这类 rendered diagram -> raw source 编辑路径。
- 非折叠 Document selection 下 Enter-to-edit lens，包括普通文本 selection 和结构 selection。
- 选区小范围 source lens。
- 中等块 source lens。
- 大块复杂结构进入 Source/Split 或简化 source panel。

验收:

- 普通文本、数学、简单 block/call 至少有可见扩选路径。
- 鼠标拖选、Shift+Left/Right 和 source line/column 版 Shift+Up/Down 能在 Document mode 中形成 provider-backed 文本 selection；不能只依赖 Source/Split source editor selection。真正视觉行 Shift+Up/Down 仍需后续实现。
- 点击或方向键移动到普通文本显示 caret；移动到结构对象显示 selection，不显示假 caret。
- 非折叠 selection 状态下裸 Enter 在 Document surface 中打开 lens；普通文本 caret 下 Enter 仍是换行/新段落/列表续写，普通文本 selection 的 Shift+Enter 才是换行替换选区。
- source lens 打开时保留当前渲染选区高亮。
- Inline math lens 是一行克制输入槽，例如 `$x$` 默认在公式或 caret 上方显示一行 `$x$` source；空间不足时翻转到最近不遮挡位置，不能切开 SVG 页面或遮挡当前公式。
- Fletcher/CeTZ 等多行 lens 根据内容自适应高度，超过最大行数才滚动；宽度随内容和可用空间自适应，超过最大宽度才折行或内部滚动，且可以临时拖动避开内容。
- Lens 旁只有两个轻量圆形 icon 按钮: check 确认、x 取消；Enter/check 只在最新 draft 编译成功时提交，Escape/x 取消，focus 离开时成功则确认、失败则取消。
- Theorion/showybox/Touying body 内普通文本可以直接点击编辑，不因为外层容器存在就默认整块 selection。
- Document mode 输入 `$` 能自动打开单行 inline math lens，Enter 确认，Escape 取消。
- source lens 输入时生成临时 patch，并 debounce 编译和渲染。
- source lens 实时预览成功时更新 SVG。
- source lens 编译失败时保留上一版成功渲染，并在 lens 内显示局部错误。
- source lens 提交后形成可撤销事务。
- Escape 可以取消本次未提交编辑。
- Source lens 不改变 SVG 页面布局。
- 高复杂度范围只提供进入 Split/Source 的轻量提示或按钮，不自动切换。

### Phase 7: Workspace、多文件、资源和包

目标: 支持真实 Typst 项目。

重点:

- workspace root 和 main file。
- `#import`。
- `#include`。
- 最近工作列表、单文件 `.typ` 打开、Tylina draft virtual workspace、打开/创建项目目录和可收起 workspace/file tree 侧栏。
- 图片和数据文件。
- `@preview` 包缓存。
- memory files 同步。
- 从 `local/github/compiled` 选择 CeTZ/Fletcher/theorem/Touying 等最小 fixture 候选。
- 从 `local/github/compiled-typst/generated` 选择 native/math/theorems/Touying 等更小、更清楚的 fixture 候选。

验收:

- `workspace.files` 中的 imported Typst file 可以参与真实编译和 source mapping，imported file 内的中英混排 offset 能映射到 rendered positions，并能从 rendered point 回到 imported file source range。
- 侧栏默认低打扰收起，开关主入口在右上角；展开后先显示 Workspaces/Recent，再按当前 workspace 显示 file tree；最近项覆盖项目文件夹、单独 `.typ` 文件和 Tylina 草稿；打开文件/文件夹和新建草稿有明确入口。
- long-lived serve session 把每次请求的 `workspace.files` 当作完整 memory file set，同步移除缺失文件，不能继续使用 stale import。
- imported file 的 source lens draft/commit/undo 在 editor state 中按 file path 工作，compile workspace 不能把 imported file patch 写到 main file。
- Source/Split 显式源码编辑面能跟随 imported file range，显示对应 file 源码，编辑和 undo 不能改写 main file。
- 内存 SVG image resource 可以通过 sidecar 参与真实 Typst 编译；中英混排文档里的 image source range 可以生成 selection box，并从 image hit 回到完整 image 调用。但不能把这扩大成完整资源 UX。
- `#include` 的文件修改能触发合理更新。
- 图片、数据文件和包缓存路径有明确规则。
- Tinymist memory files 语义已经评估并记录。
- fixture 不整批复制大语料，每个样例都有 UX 覆盖说明。

### Phase 8: 第三方包通用体验

目标: CeTZ、Fletcher、theorem/theorion、Touying 等包至少达到 Level 3 支持。

当前状态: 已有多组 package backend/source-mapping fixture 和少量真实窗口 source lens 纵向切片，但 Phase 8 仍未完成。下一步不是继续勾更多“某个小样例能打开 lens”，而是先重新定义 Level 0-3 的验收标准，并把今天确定的 Document target、active edit range、editing surface、自动/Enter-to-edit lens 和 Source/Split 显式源码编辑面套到每类复杂包结构上。

重点:

- 包输出能显示可靠选区或 outline。
- 包调用必须定位到 provider-backed source target；如果只能定位粗 range，就显示明确 coarse selection 或进入显式源码编辑面，不能伪造细 caret。
- source lens 能编辑 package 调用、literal 或参数。
- 大块复杂结构不强塞浮层。
- 真实 fixtures 覆盖常见包输出。

验收:

- CeTZ 小样例先重新研究完整目标: canvas/content 文本、draw call、shape、coordinate、label、参数和长 canvas 显式源码编辑面分别如何定位、选择、lens 编辑或进入 Source/Split。已有 label source lens 只能算证据。
- Fletcher 小样例先重新研究完整目标: node/edge label、node/edge 参数、diagram 参数和长 diagram 显式源码编辑面分别如何定位、选择、lens 编辑或进入 Source/Split。已有 node label source lens 只能算证据。
- theorem/theorion/showybox 样例要区分 body 内普通文本、title/参数、body range 和完整容器调用；普通文本应尽量 direct edit，结构参数和复杂块再进入 lens 或 Source/Split。
- Touying 小样例要区分 slide body、title slide、theme config、subslide/pause/only/uncover 和 slide navigator；已有 first slide body 切片不能代表完整 Touying UX。
- 每个进入 Level 3 的 package fixture 都要覆盖 compile/render、click target、selection/outline、selection ladder 或 provider coarse target、source lens/Source edit、live preview、commit、undo、错误恢复和真实窗口截图。只覆盖其中一部分时，只能记录为 evidence。

Touying 工作流的目标:

- Touying 首先作为真实 Typst package/workspace 被编译和预览，不重写它的语义。
- 支持按需 slide navigator；它不能成为 Document mode 的默认常驻 UI。
- 支持当前 slide / page 定位，后续再处理 subslide、pause、only、uncover 等更细粒度状态。
- 点击 slide 内容时能定位源码或打开合理 source lens。
- 主题配置、title slide、普通 slide block 等复杂结构，优先进入 Source/Split 或 source lens，不做早期专用表单。
- presentation preview 可以后置，但 fixture 和页面导航要尽早作为回归场景保留。

### Phase 9: 完整 Source/Split 模式

目标: 源码编辑成为一等能力，同时保持 Document mode 简洁。

重点:

- Source mode 具备可靠编辑体验。
- Split mode 同步 selection、scroll 和 errors。
- Source/Split source editor 能承接 active edit range，浅高亮并滚入当前 range。
- Split 左右分隔线已有第一版 pointer/keyboard resizer，并把 source pane ratio 存入 view preference；这只是布局控制，不代表 scroll sync 或 active range decoration 完成。
- Monaco active range decoration 和 collapsed mirror caret 已有第一版: 失焦 Source editor 会浅高亮右侧 Document/其它 surface 产生的 provider-backed 非折叠 source range，collapsed range 会显示非交互 mirror caret；聚焦 Source editor 时仍使用 Monaco 原生 caret/selection。
- 从 Document mode 进入 Source/Split 时定位当前 source range。
- 长源码里从 Document/Split/Source 切换时，当前 selected source range 必须滚入 source editor 可见区域；第一版已覆盖 Source/Split 打开时选区可见，完整双向 scroll sync 仍未完成。
- 从 Source/Split 返回 Document mode 时保持上下文。
- 左侧 Source editor 已接入第一版 Monaco code editor surface；下一步是把它推进到真正可复用的 source editor/LSP bridge。Electron/Web 方向继续优先 Monaco；`local/typesetter` 证明源码编辑器应承接 completion、hover、diagnostics、semantic highlighting、formatting、search、快捷键和 offset 转换职责，但它的 GTK/sourceview UI 技术栈不复用。
- 已有第一版 language-service bridge 纯模型、renderer client/transport 边界、main 侧 Tinymist LSP stdio transport 底座、Electron IPC/preload 边界和 renderer IPC session，覆盖 workspace root URI、main file URI、memory files/resources、LSP textDocument open/change/close 通知、completion/hover/signatureHelp/documentHighlight/definition/references/documentSymbol/selectionRange/prepareRename/rename/formatting/rangeFormatting/codeAction/codeAction resolve/semanticTokens full + delta、inlayHint request/resolve 参数、publishDiagnostics 到 source marker 的映射、标准 `Content-Length` JSON-RPC framing、`tinymist lsp` 进程管理、dev 启动优先复用显式命令或已构建 local binary，fallback 使用真实 CLI package `tinymist-cli`、renderer request/notification/server notification 的 IPC 通道、Tinymist server-to-client request response、`workspace/configuration` 响应、renderer initialize 的 `workspace.configuration` / `textDocument.signatureHelp.dynamicRegistration: false` / `textDocument.documentHighlight.dynamicRegistration: false` / `textDocument.definition.linkSupport` / `textDocument.references.dynamicRegistration: false` / `textDocument.documentSymbol` hierarchical support / `textDocument.selectionRange.dynamicRegistration: false` / `textDocument.rename.prepareSupport` / `textDocument.formatting` / `textDocument.rangeFormatting` / `textDocument.semanticTokens.full.delta` / `textDocument.inlayHint.dynamicRegistration: false` 声明和已确认的 Tinymist client `initializationOptions`，以及 Source/Split 的标准 initialize/initialized + 当前 active document + workspace 其他 `.typ` memory files didOpen/didChange/didClose + workspace resources `tinymist/fsChange` 增量同步纵向切片；completion initialize 已向 Tinymist 声明 `completionItem.insertReplaceSupport`、`completionItem.commitCharactersSupport` 和 `completionItem.resolveSupport`，code action initialize 已声明 `codeAction.resolveSupport`；编辑器显式资源更新使用 `isSync: false`，真实 smoke 已验证 `#read("data.txt")` 缺失资源 diagnostics 可通过内存 resource 插入清空；第一版 opt-in 真实 Tinymist LSP smoke 已用 `local/tinymist/target/debug/tinymist` 跑通 initialize/open main/imported `.typ`/completion/hover/signatureHelp/documentHighlight/definition/references/documentSymbol/selectionRange/rename/formatting/rangeFormatting/codeAction/semanticTokens full + delta、inlayHint/diagnostics publish-clear/resource fsChange diagnostics clear；diagnostics source markers/hover 已有第一版 Monaco 接线，completion/hover/signatureHelp/documentHighlight/definition/references/document symbols/selection ranges/rename/formatting/code action/semantic tokens full + delta/inlay hints 已有第一版 Monaco provider bridge，按当前 model URI 和 open document 状态过滤后请求 renderer session client；Monaco completion/signatureHelp trigger characters 已对齐 Tinymist LSP 初始化声明；completion 第一版已映射 LSP `CompletionItem.textEdit` 的 precise range/newText 和 `InsertReplaceEdit` 的 insert/replace ranges，在 Monaco UI 提供真实 enum 时支持 `insertTextFormat: 2` snippet 插入规则，把合法 `additionalTextEdits` 映射为 Monaco text edits，把合法 `labelDetails` 映射为 Monaco structured label，并把合法 completion `command` 映射为 Monaco suggestion command，并通过 `completionItem/resolve` 合并 detail/documentation/additionalTextEdits，但不代表 tags 或 itemDefaults 完成；signatureHelp 第一版映射 LSP signatures/parameters 到 Monaco parameter hints，但不代表 lens 内参数提示 UX 完成；documentHighlight 第一版映射 LSP document highlights 到 Monaco document highlights，真实 smoke 只验证 Tinymist 当前 loop/break 相关语法高亮，不代表变量引用或全量 symbol occurrence 高亮质量完成；inlayHint 第一版映射 LSP `InlayHint[]` 到 Monaco inlay hints，真实 smoke 只验证简单函数调用参数提示，不代表 workspace refresh、主题视觉质量或 lens 内参数提示 UX 完成；definition/references/document symbols/selection ranges/rename/formatting 第一版只映射 LSP `LocationLink` / `Location` / `Location[]` / 嵌套 `DocumentSymbol[]` / `SelectionRange` parent chain / `prepareRename` range/placeholder / WorkspaceEdit text edits / `TextEdit[]` formatting edits，不代表 workspace outline UI、Document target selection ladder、formatter 质量/配置、resource rename 或完整跨 workspace 导航质量完成；code action 第一版覆盖 LSP command、WorkspaceEdit text edit 和 `codeAction/resolve` 映射，不代表 command 执行安全模型、resource operations、复杂 edit 或真实 quick fix 质量完成；semantic tokens 第一版覆盖 Tinymist legend/full request/delta request 到 Monaco `Uint32Array` 或 token edits，不代表主题质量或复杂项目语义高亮验收完成；workspace sidebar/main-file switch UI 已有第一版可收起 untitled 切片，`.typ` 文件可切换当前 main file，Source-only 不再作为用户模式入口。下一步是扩展真实 Tinymist completion/code action/document symbol/selection range/rename/formatting/inlayHint/resource 质量、更完整 workspace/package cache/font lifecycle、Document/lens diagnostic UX、真实打开/创建项目和文件树模型，再扩展 source/doc 双向定位。
- Source/Split 左侧、source lens、Invisible Parts strip 后续复用同一 source editor/LSP bridge；不能让每个 overlay 各写一套正则补全、高亮和错误展示。

验收:

- Document/Source/Split 自然切换。
- Source/Split 可以处理长块、复杂宏和编译错误。
- Source/Split 有最小 diagnostics、completion、hover、signature help、document highlight、document links、document colors/color presentations、definition、references、document symbols、selection ranges、rename、formatting、code action、semantic tokens full/delta 和 inlay hints provider/marker 接线；lens 已有第一版 completion/hover/signature help/document highlight/document links/document colors/color presentations/definition/references/documentSymbol/selectionRange/rangeFormatting/codeAction/diagnostics/full/delta semantic tokens/inlay hints/resolve remap，后续继续复用同一 source editor/LSP bridge。
- Monaco/Tinymist LSP spike 至少证明 main file 和 imported file 的 model URI、open/change/close、workspace resources sync、UTF-16/UTF-8 offset 转换、diagnostics 生命周期、completion/hover/signatureHelp/documentHighlight/definition/references/documentSymbol/selectionRange/rename/formatting/codeAction/semanticTokens full + delta、inlayHint 请求都能稳定工作；当前完成到 bridge/client 输入模型、main stdio transport 底座、Electron IPC/preload 边界、renderer IPC session、workspace `.typ` memory files open/close、workspace resources `tinymist/fsChange` sync、Tinymist server request/configuration 响应、真实 Tinymist LSP completion/hover/signatureHelp/documentHighlight/definition/references/documentSymbol/selectionRange/rename/formatting/rangeFormatting/codeAction/semanticTokens full + delta、inlayHint/diagnostics/resource fsChange smoke、diagnostics source marker/hover 映射、Monaco completion/signatureHelp triggerCharacters 对齐 Tinymist、insertReplace capability/textEdit/insertReplace/snippet/additionalTextEdits/labelDetails/command 映射、Monaco completion/hover/signatureHelp/documentHighlight/definition/references/documentSymbol/selectionRange/rename/formatting/codeAction/semanticTokens full + delta、inlayHint provider/resolve bridge 和第一版 workspace sidebar/main-file switch UI，不能把它当成真实 Tinymist LSP/Monaco 语言功能质量或完整 workspace UX 完成。
- 没有错误时不显示常驻 diagnostics/status。
- 错误定位不会自动抢走用户的编辑上下文。

### Phase 10: 桌面产品化、性能和复评

目标: 变成真实桌面写作工具，并建立长期回归能力。

重点:

- 打开/保存本地项目。
- 系统字体。
- package cache 持久化。
- autosave 和 recovery。
- 导出 PDF/SVG。
- 性能基准。
- 真实渲染回归语料。
- WASM provider 复评。

验收:

- 本地项目可打开、保存、关闭、重开。
- 关闭重开后能恢复未提交草稿或提示恢复。
- 常见单页文档交互反馈目标低于 200ms。
- 关键 fixtures 有真实渲染截图或等价检查。
- 如果复评 WASM provider，它必须满足同一套 source/doc mapping 标准。

## Core MVP 标准

Core MVP 不是“支持所有 Typst 包的高级编辑器”。它只需要证明这条路成立:

1. 真实 Typst source 能编译并渲染。
2. 修改 source 能更新预览。
3. 点击渲染内容能通过 provider 定位源码。
4. 普通文本能放 caret 并输入。
5. 选区能逐级扩大并作用于 source range。
6. 普通文本 caret、结构 selection、active edit range 和 editing surface 的状态模型成立。
7. source lens 能编辑局部源码，且 `$` / `#` / `@` 这类自然输入能自动进入对应 trigger lens；可附着 `<label>` 有 chip/lens，带 trailing label 的对象 range 不丢失 label。
8. Raw/code block 能原位编辑正文和语言 tag；Mermaid/mmdr 这类图形输出能通过 block selection 回到 raw source lens。
9. 编译失败时保留上一版成功预览。
10. Document/Source/Split 能自然切换。
11. UI 在无错误时保持清爽。
12. 至少一个真实浏览器或桌面 smoke 能点击、输入、扩选、删除、source lens 实时预览，并断言渲染更新。


## 不要做的事

- 不要用 SVG `textContent`、可见文本、DOM 顺序或重复文本匹配来反推源码。
- 不要一开始就为每个包做专用编辑器。
- 不要把 `local/github` 或 `local/github/compiled` 的大语料整批搬进仓库；只挑小型、可解释的 fixtures。
- 不要把 Source mode 当成普通用户体验的替代品。
- 不要在没有真实 provider 前宣称 caret/input 完成。
- 不要让测试 provider 冒充真实 provider。
- 不要写一堆未来可能会改的协议细节到文档里。
- 不要把旧 typst.ts Web 原型的已完成项写成当前独立 Electron 仓库已完成项。
