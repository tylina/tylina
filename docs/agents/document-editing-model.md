# Document-level 编辑模型

本文档定义 Tylina 后续实现光标、占位锚点、selection、source lens、`set`/`show` rule 编辑时必须遵守的原则。目标是让 Document mode 真正成为默认写作界面，而不是把源码编辑藏在渲染页后面。

## 核心目标

Tylina 要做的是 Typora-like Typst 编辑器。用户主要面对渲染后的文档，所有基础写作动作都必须在 Document-only 界面里有可见反馈:

- 点击后能看到 caret 或 selection。
- 输入后能看到文档层面的变化，不能只改了 source 但页面没有反馈。
- Enter、连续 Enter、Backspace、Delete、paste、IME、方向键和扩选都要保持可理解的文档状态。
- 空标题、空列表项、空段落这类还没有真实 glyph 的位置也必须能显示 caret。
- 点击或方向键移动到可直接编辑文本时显示 caret；移动到数学公式、图形、包输出或其它结构对象时显示 selection，高亮当前可编辑区块。
- selection 高亮的范围按裸 Enter 进入编辑；在当前输入焦点属于 Document surface 时统一打开 selection lens，而不是用回车替换选区。Split/Source 仍要定位并浅高亮同一 active range，但右侧 Document surface 的 Enter 语义不能退回普通文本替换。
- 当 Document mode 遇到不适合直接 WYSIWYG 输入的上下文时，应自动打开克制的 lens，而不是要求用户先切 Source/Split 或先手动点按钮。
- lens 打开时，lens 是当前编辑焦点；Document caret 不能和 lens caret 同时抢焦点。
- 普通用户不能靠切到 Source/Split 才知道发生了什么。

Typst source 仍然是唯一真实数据源。这里的重点不是引入另一份富文本模型，而是把用户操作提升为 document-level intent，再由 provider 和 source patch 落回 Typst source。

## 当前证据

本设计基于当前仓库和本地参考的已确认事实:

- Typst/Tinymist 的 click-to-source 依赖 compiled document/frame、glyph span 和 source span，不是 SVG visible text。
- Typst 的 `jump_from_cursor` 只在源码 offset 附近存在 Text/MathText leaf 时自然返回 rendered position；空行、空标题、空列表 marker 不保证存在可布局文本，因此不能靠原始 offset 映射保证 caret 出现。
- Tinymist preview 通过 page-space coordinate 发送 `src-point`，后端在当前成功编译结果上解析 source 位置；memory files 和长期 session 是实时体验的基础。
- Typst `set` rule 和 `show` rule 会影响后续或匹配内容的真实渲染；尤其 `show` rule 可以完全改写元素外观，源码和可见文本不保证是一一对应关系。
- 当前 Tylina 已有 provider-backed click、caret、selection boxes、selection ladder、source lens live draft 和第一版 Document 输入。Document-only selection 已有第一版 Shift+Left/Right source-backed 文本扩选/缩选、第一版 Shift+Up/Down source line/column 扩选/缩选、第一版 Shift+Click 文本扩选、第一版 double-click 文本选词和第一版 mouse drag selection；鼠标拖选在 pointermove 阶段已有第一版实时 provider-backed 高亮反馈，但还未覆盖跨页/跨文件、拖动自动滚动和结构对象拖选；还缺少三击、真正视觉行 Shift+Up/Down、可发现的扩选入口和完整结构化选择反馈。
- 当前 Document mode 已接入第一版隐藏 input bridge，让普通页面点击后的键盘、剪贴板和 composition 有真实 DOM textarea 承接；中文 composition commit、非 composing input/value fallback 和 CDP 可验证的 preedit draft compile 路径已能写回或预览 source 并重新渲染。它还不是完整平台 IME 方案: 真实输入法候选确认/取消、回车/空格选词、Backspace 改候选和跨平台输入法仍要继续实测。
- 真实中文 IME 的候选窗位置取决于当前 focused native input control。input bridge 不能长期固定在左上角或隐藏成 1px 控件；它必须跟随 provider-backed caret/page coordinate。composition preedit 是 transient document input state，但 Tylina 的可见文档反馈应来自 rollback-only compile workspace: preedit 进入 document composition preview draft 并触发真实 Typst 渲染，最终 commit 用 compositionend/input fallback 的中文替换原始 source range；preedit 不进入 canonical source、workspace source revision、undo history 或 Source/Split 用户源码。
- 本地 `local/editor` 里的 ProseMirror、Slate、wangEditor、Tiptap 等富文本实现都把 composition 当作独立输入状态处理: keydown 普通命令在 composing 时暂停，`insertCompositionText`/`deleteCompositionText` 不当最终内容抢写，compositionend 或后续 input 才提交最终文本。Tylina 可以参考这个事件边界，但不能引入 contentEditable DOM 作为 canonical model；我们的中间态必须落到 Typst draft compile，而不是 DOM 文本。
- 当前 source lens 已从 textarea overlay 进入第一版 Monaco source surface。它证明了 live draft、局部错误、提交/取消和边缘定位路径，并已有 `$` / `#` / `@` 的第一版自动 trigger lens；trigger lens 打开时只创建 lens-local draft，不把触发字符或未闭合 marker 写进 pending preview source、committed source 或 history。lens blur 和 collapsed boundary ArrowLeft/Right/Up/Down 已接到统一 finish intent: 成功 draft 确认，失败 draft 取消，pending 时等待当前 draft 结果；invisible source lens 的方向键离开会在 lens 关闭后从最新 editor state 继续走 provider-backed Document target resolution，避免停在 invisible range 边界后又立刻重开同一个 lens。lens 内裸 Enter 已统一为确认语义，不再依赖 `commitOnEnter` 旧开关；Shift+Enter 和 Cmd+Enter 都走 lens-local newline input。Enter/check 确认 invisible source lens 时会安排一次默认向下离开 invisible target 的 Document target resolution，防止确认后没有 caret/selection/lens/code-area 反馈。真实 Electron/CDP 已验证鼠标外部点击 finish: 成功 inline math draft 会提交并更新真实渲染，失败 code draft 会取消且 source 不被污染。第一版 lens Monaco 切片复用 Source editor 的 Tinymist TextMate grammar/theme，并把 lens-local draft 映射成完整 source document 后请求真实 Tinymist completion、hover、signature help、documentHighlight、documentLink、documentColor、colorPresentation、full/delta semantic tokens 和 inlay hints；Tinymist diagnostics marker、documentHighlight、documentLink、documentColor、colorPresentation edits、semantic tokens 与 inlay hints 都会从完整 draft source range 局部化回 lens model 后显示。Source/Split 和 source lens 的 inlay hints 已有第一版 stale-while-revalidate cache，只复用上一份真实 Tinymist hints，source lens 恢复缓存时还必须匹配当前 lens 的真实 source range scope，真实空响应会清除缓存。Completion additionalTextEdits 已有 lens-local 保留和 lens 外丢弃的单元覆盖。这只证明语法高亮、completion、commit characters、hover、signature help、documentHighlight、documentLink、documentColor/colorPresentation、局部 diagnostics、full/delta semantic tokens remap、inlay hint/resolve remap 和第一版 inlay stale cache 的基础路径，不代表 Tinymist 侧 range semantic tokens 支持、completion resolve / additionalTextEdits 真实 UI 矩阵、完整 inlay refresh/真实窗口闪烁验收、颜色 picker 真实 UX 或真实窗口视觉验收完成。它还不是完整 lens 机制，最终单行/多行 UI、rendered preview 双向同步、`<label>` chip/lens、外部点击新 hit 合并和完整 lens 内 LSP source editor surface 仍未完成。自动 trigger lens 必须同时覆盖 Document-only 和 Split 右侧 Document；第一版已修正 trigger draft 的 active editing surface 判断，Split 右侧 Document 输入 `#` 不再因为 `mode === 'split'` 返回 null。
- collapsed caret 无 text rendered position 时自动转 structure selection 的旧 fallback 已删除。Renderer 也不再在 provider remap 暂时缺 caret 时复用上一版 input bridge 坐标；没有 provider-backed caret 或 preview placeholder caret 时，不画旧位置 bridge。`tylina-tinymist` provider 也已删除空行、空标题、空列表和空枚举 marker 的相邻行/相邻 marker 坐标推断: raw 空行或空 marker source offset 现在应返回空 positions。空标题、空列表、空枚举和空术语 marker 已有第一版 preview-only NBSP anchor 切片；`/ ` 术语 marker 的 preview source 需要临时补成 `/ NBSP: ` 才能真实编译和映射，但 canonical source 不写入 anchor 或冒号。空 marker 的第一版 Backspace 退化已能删除 marker 和 marker 后空白，回到普通空 edit position；空行/空文档 edit position 也有第一版 compile-only NBSP anchor，canonical source 仍为空或真实换行。连续空段落、空样式 run、term description slot、Delete、IME、真实窗口截图和完整方向键仍未解决，正式路线必须靠 preview-only 有效字符 placeholder/anchor，而不是相邻行猜位置、复用旧 bridge 坐标或把空白 range 伪装成 selection。
- Source/Split 左侧 Source editor 已进入 Monaco + Tinymist LSP bridge 路线，并已有第一版 `.typ` memory documents、Monaco providers、diagnostics markers/hover、workspace resources `tinymist/fsChange` 同步、Tinymist TextMate grammar syntax tokenization、Tinymist semantic tokens 和可见 Tinymist completion widget。Monaco model URI 与 Source document URI 必须按 Monaco 规范化后比较，否则 `untitled:///main.typ` 会被 model 序列化为 `untitled:/main.typ` 并导致 provider 不发真实 request；这个回归已有测试和真实 `#r` completion widget 截图验证。Monaco LSP providers 不能绑定到每次 source version sync 完成后的瞬时布尔值，否则快速输入时会在 didChange/didOpen resync 间隙卸载 completion provider；正确边界是 session/languageId 维度常驻 provider，请求时仍检查当前 URI 已 open，并让 Tinymist 返回真实结果。真实 Tinymist LSP smoke 已确认 `$ a $`、`$ al $`、`$ alph $` 三个数学前缀都能返回 `alpha`，因此 Source/Split 中相同矩阵若不弹，更优先排查 Monaco provider 生命周期、model sync 和 UI 过滤，而不是伪造 completion。这里的 providers/bridge 仍只是接线和第一版 UI 切片，不能等同于真实 Tinymist language feature 质量完成。手写 Monarch tokenizer 已删除；源码语法 tokenization 现在使用 vendored Tinymist `typst.tmLanguage.json` + `vscode-textmate`/`vscode-oniguruma`，并把 Tinymist TextMate scopes 映射成 Monaco theme token，再叠加 Tinymist semantic tokens。Vite dev 里的 `vscode-oniguruma` `?url` 可能先返回 JS proxy module，loader 必须 unwrap 后 fetch 真实 wasm bytes；renderer CSP 必须允许 `'wasm-unsafe-eval'` 但不能放宽到普通 `'unsafe-eval'`；裸 `text` semantic token 会压掉 TextMate markup scopes，应过滤掉但保留带 modifier 的 strong/emph/math text token。TextMate scopes 和 scope-to-token 映射只属于 Source editor presentation layer，不能用于 Document target、structure selection、caret/source mapping 或 invisible parts 判断。2026-07-07 用本地 `local/tinymist/target/debug/tinymist` smoke 验证 `textDocument/semanticTokens/range` 返回 `method not found`，因此目前不能向 Tinymist 声明 range semantic token 支持，也不能注册 Monaco range semantic token provider；继续只使用真实 full/delta semantic tokens 和 TextMate grammar。Source lens 已开始复用同一套 Monaco/Tinymist surface 做语法高亮、completion/commit characters、hover、signature help、diagnostics、full/delta semantic tokens remap 和 inlay hint/resolve remap；Invisible Parts strip 后续也应复用这条 bridge，而不是各自实现补全、高亮、diagnostics 或 inlay hints。但完整 workspace 文件树、资源保存/重命名、字体、package cache、semantic tokens 主题质量、completion resolve 真实 UI 质量、复杂 language feature 质量、range semantic tokens 的 Tinymist 侧支持、inlay refresh 和 Invisible Parts strip LSP 复用仍未完成。

- 最新 lens LSP surface 已在上述基础上继续接入 commit characters、hover、signature help、documentHighlight/documentLink/documentColor/colorPresentation remap、局部 diagnostics marker、full/delta semantic tokens remap、inlay hint/resolve remap、第一版 inlay stale cache、completion additionalTextEdits lens-local/outside localization 测试和 code action resolve 的 lens-local edit remap；lens Monaco model/provider 现在使用独立 `tylina-source-lens-typst` language id，复用同一 Tinymist TextMate tokenizer/theme，但不会把每个 lens 的 provider 叠到全局 Source editor `typst` language 上；`#` code lens 和 `@` reference lens 打开并获得焦点后会在 lens draft document 已同步到 Tinymist open document 后触发 Monaco 原生 suggest，避免 suggest 早于 LSP sync 而返回空列表；completion resolve 只能在 Tinymist initialize 明确声明 `completionProvider.resolveProvider` 时请求，未声明时 Source/Lens provider 必须直接返回原 completion item，不能无条件打 `completionItem/resolve` 造成 method-not-found 噪声；真实 Electron/CDP 已验证空 draft 中点击空白页会进入 preview-only anchor，随后输入 `#` 打开 lens，并在同步后显示真实 Tinymist completion items，例如 `align` / `alignment` / `angle`；当 Monaco suggest widget 可见时，lens 内裸 Enter 先交给 Monaco 接受选中 completion，不触发 lens confirm，真实 CDP 已验证 `#` 可接受为 `#align()` 且不污染 committed source；lens 取消、提交、边界离开或卸载前必须先隐藏 Monaco suggest/hover overflow widgets，避免残留的补全文档或 hover 拦截后续 Document 点击和输入；inline math / invisible source / coarse selection lens 不默认弹补全，避免打扰；未完成项相应收敛为 Tinymist 侧 range semantic tokens 支持后再启用、完整 inlay refresh/真实窗口闪烁验收、completion resolve / additionalTextEdits 真实 UI 矩阵、code action command 执行安全模型、resource edit、颜色 picker 真实 UX、复杂 workspace/package 质量和真实窗口验收。

## 最高优先级原则

### 1. Source canonical, Document interactive

Source 是 canonical state，但用户的基础操作不是“源码 offset 操作”。Document mode 接收的是文档意图:

- 在这个视觉位置放置 caret。
- 在这个文本附近继续输入。
- 创建新段落、新标题、新列表项。
- 选择这段可见内容、这个数学块、这个图形、这个 theorem body。
- 对当前选区打开局部编辑。

内部可以把这些意图翻译成 source patch，但 UX 验收必须看 Document-only 是否有反馈。

### 2. 没有真实映射就不要假装完成

Document caret、selection、lens anchor 必须来自 Typst/Tinymist-aware provider 或经过真实 Typst 编译验证的 preview anchor。禁止用以下信息冒充:

- SVG `textContent`。
- SVG DOM 顺序。
- 可见文本匹配 source。
- renderer debug span 的未验证猜测。
- 相邻行或同类结构推断出的长期坐标。
- test provider 返回的假 range。

如果 Tinymist/Typst provider 已经能给出精确 source range、semantic target、rendered boxes 或 page hit result，生产路径就不需要也不允许再用可见文本匹配来补 source mapping。源码字符串本身仍然可以用于 Source editor、IME patch、Unicode word boundary、provider 已确认 range 内的文本编辑等 source-local 操作；被禁止的是从 SVG/DOM/rendered visible text 反向匹配源码或判断 Typst 结构。

Source/Split 是明确的源码编辑 surface，不是用来掩盖 Document target 缺失的 fallback。provider 明确返回的粗 source range 可以作为 coarse structure selection 显示，并进入 lens 或 Source/Split 编辑；但前端不能在 provider 缺 caret、缺 target 或无法稳定定位时自己造一个粗 range。这里要删除的 fake fallback 主要指空标题、空列表项、marker 后空内容、空白 range 或 provider 缺 caret 时用相邻内容、源码 offset、旧 bridge 坐标或 renderer DOM 猜光标位置；点击或方向键明确命中 `#rect()`、figure、display math、shape 等可见结构对象后显示 provider-backed structure selection 是目标行为，不是 fallback。

### 3. Document-only 事事有反馈

如果用户在 Document mode 做了一个基础编辑动作，界面必须立即进入一个可解释状态:

- 成功: 预览更新，caret/selection 显示在新位置。
- 正在编译: 保留上一版成功预览，显示 pending caret/selection 或 anchor 状态，不显示旧位置误导用户。
- 编译失败: 保留上一版成功预览，在当前编辑入口附近显示局部错误；不把用户强制丢进 Source/Split。
- 无法直接表达: 不伪造 caret 或 range；如果 provider 已给出可解释的 source range，就打开贴近当前位置的 lens，或切到对应 Source/Split editing surface 并定位该范围。

“source 已经变了但 Document 看不出来”不算完成。

### 4. 首屏加载不能伪装成可编辑文档

应用启动、打开项目、加载字体/资源/包、启动 provider 或等待第一次真实编译时，Document mode 不能显示假的页面内容、假的 caret 或假的 source mapping。首屏只允许出现明确的 loading/progress/skeleton 状态:

- provider、workspace 或 first render 尚未 ready 时，Document 点击、键盘编辑、selection 和 source lens 都不可用。
- loading UI 可以显示进度条、步骤状态或页面骨架，但不能出现会被误认为真实 source-backed 文档的占位正文。
- 如果还没有任何成功渲染，第一次编译失败应显示错误空状态、Source/Split 修正入口或重试入口，不能显示旧 scaffold 预览。
- 如果已经有上一版成功渲染，后续 pending compile 可以保留上一版成功预览，但必须标记 pending，并清除或降级不再可靠的 caret/selection。
- 普通测试环境需要 scaffold 时，scaffold 只能用于 UI contract 测试，并必须在状态和命名上显式标注；运行时产品路径不能把 scaffold 当作 loading placeholder。

## 关键概念

### Document selection

Document selection 是当前用户在文档上的编辑状态，不只是一个 source range。它至少包含:

- 所属 file path。
- anchor/focus source range 或 collapsed source offset。
- provider 返回的 rendered caret/selection boxes。
- selection kind: caret、text range、structure range、block range、lens range、provider coarse range。
- 当前是否有 draft、是否等待编译、是否由 lens 接管焦点。

Collapsed selection 显示 caret。非 collapsed selection 显示 provider-backed selection boxes。粗结构 range 不能被虚构成细 caret。

### Document target

Document target 是点击、方向键移动或 provider hit-test 后得到的交互目标。它决定 Document 面上显示 caret 还是 selection:

- text caret target: 当前位置是可直接编辑文本，显示 provider-backed caret。
- inline object target: 当前位置是 inline math、短 raw/code、link 等原子 inline 结构，优先显示对象 selection。
- block object target: 当前位置是 display math、table、figure、CeTZ/Fletcher、theorem、Touying slide body 等块结构，显示结构 selection。
- text inside styled container target: 当前位置是 table cell、figure caption、theorem、showybox、slide body 等容器里的普通文本，并且 provider 能定位到真实文本 source range 时，优先显示 text caret；只有双击、selection ladder 或非 Option 的扩选快捷键才扩大到 cell/caption/body/container。
- invisible source target: 当前位置是有明确 source range 但没有普通 visible text span 的源码片段，例如 `#set ...`、`#show ...`、`#let ...`、`#import ...`、comments、metadata 或 `#pagebreak(...)`。它和 visible structure selection 同优先级，但默认交互不同: 命中 invisible part 时自动打开对应 source lens-like editor 或 page/document code strip，不需要先显示 selection box 或点 `{}`；Option/Alt 则一次性显露这些 strip/affordance。它不能画假 caret，也不能用 placeholder 吃掉。
- provider coarse target: provider 明确证明当前只能安全落到一个粗 source range 时，显示粗 selection，并允许 Enter/lens 或 Source/Split 进入该 range；如果 provider 无法证明 target，就不显示前端自造的 caret、selection 或 range。

Document target 的优先级是一次 target resolution 的决策顺序: text span > visible structure selection / invisible part lens-or-code-area > placeholder anchor。每次点击、方向键、Backspace/Delete 边界或 lens 结束迁移到候选位置后，都必须按这个顺序判断当前位置应该显示 caret、selection、invisible lens/code area 还是 placeholder。换句话说，Document mode 的默认视觉反馈必须非常简单: 可编辑文本是 caret，非文本但可见的内容是 selection，不可见但有语义 source range 的内容是 code area/lens/affordance，只有没有 text span、没有 visible structure、也没有 invisible source target 的空编辑位才用 placeholder。可见 shape、image、display math、figure/table 外壳、CeTZ/Fletcher 图形、raw block 渲染出的 diagram 这类对象不能画一个猜出来的文本光标；它们先成为 source-backed structure selection，再由 Enter、双击、selection ladder、source lens 或 Split/Source 进入具体编辑面。可见结构精确边界本身例外: `ABC|#box()CDE`、`ABC#box()|CDE`、`|#rect()` 这类位置是可输入的插入点，不能直接吞成 structure selection；如果边界有相邻 text span，就显示普通 text caret，如果没有可用 text span，才显示 preview-only placeholder anchor。继续按方向键进入结构内部，例如 `#|rect()`，才选中完整 structure range。Invisible source 不走这个 visible structure 边界例外: `|#set text(red)`、`|#show: ...`、`|#let x = 1`、`|#pagebreak()` 的边界仍应命中 invisible source target，并打开 lens/code area 或 Option-visible affordance，而不是插入 anchor。`*strong*`、`_emph_` 这类 styled run 也按同一原则处理: marker 外侧边界是插入点，进入 marker/内容内部才由 provider 解析为对应样式范围或后续 lens/selection。

Active Document surface 有一个硬不变量: 只要用户仍在编辑 Document，状态里必须始终有且只有一个明确的反馈目标族正在负责交互: provider-backed text caret、provider-backed visible structure selection、invisible source lens/code area/affordance，或 preview-only placeholder anchor。不能出现 caret、selection、lens/code area 和 placeholder 全都没有的空状态；也不能用 Source/Split 获焦、旧 bridge 坐标、空白 selection 或隐藏 overlay 来掩盖 Document target resolution 失败。唯一允许没有 Document 反馈的情况，是用户明确把 active editing surface 切到 Source editor、workspace/sidebar、modal 或其它真实控件。

Placeholder anchor 是最后一步，不是兜底猜测。走到 placeholder 时必须能把 preview-only anchor 插进 compile workspace，并用真实 Typst/Tinymist 编译和 mapping 得到 text span/bounds；如果插入 placeholder 后编译失败，或编译成功但 mapping 返回不了 text caret position，说明 target resolver 前面的 `text span > visible structure selection / invisible part lens-or-code-area` 判断漏掉了正确目标，不能静默保留 placeholder 或改用前端坐标。实现上应把这种失败作为测试信号和状态错误: 回滚 placeholder draft，保留上一版成功 preview，记录当前候选位置和 provider 证据，然后补 provider-backed structure/invisible target 识别。

Document target resolution 绝对不能靠前端正则、字符扫描、括号匹配、行首 `#`、DOM/SVG 文本或 debug span 来判断 Typst 结构；provider 侧也不能为了通过一个场景写 `figure`、`caption`、`rect`、`pagebreak` 这类函数名/参数名特判。多行 `#figure(...) <label>`、`#figure(rect(), caption: [Caption]) <label>`、`#box[Text]`、真实包 `#theorem[Title][Body] <label>`、嵌套函数参数、caption/body 内部文本、show rule/package 输出、CeTZ/Fletcher/Theorion/Touying 等复杂结构必须来自 Tinymist/Typst-aware provider 的语义候选: selection ladder、Typst syntax tree/source mapping、render metadata 或后续专门 DocumentTarget provider。前端只能消费 provider 已经给出的 semantic target/range，并维护 UI 状态，例如 structure selection 的 return caret、lens/placeholder 的打开状态和提交状态；如果 provider 还不能证明某个结构边界，就不能在前端用正则或启发式补一个“看起来对”的结构判断。

方向键和鼠标点击都应走同一套 target 解析。比如右箭头从普通文本走到 inline math 时，先选中整个 math；再按右箭头可以离开该对象到后面的文本 caret。这样数学、图形和包输出像富文本里的原子对象一样可导航，而不是被虚构成普通 glyph caret。

点击 Document 区域空白处也不能变成“没有反馈”或让 Document 失焦。只要点击仍发生在 Document surface 内，包括页面空白、页边空白、块间空白、行尾空白和对象周围空白，都必须进入 nearest target resolution: 根据点击点所在页面、行框、段落、附近可见文本和结构对象，选择最近且最适合的 provider-backed target，然后仍按 `text span > visible structure selection / invisible source lens-or-code-area > placeholder anchor` 决策。比如点击段落行尾空白应落到该行的合法文本边界或 trailing-whitespace placeholder；点击两个块之间应优先落到可插入段落的位置；点击图形/公式/table/figure 周围应选中对应 visible structure 或进入其可编辑 caption/body text target。在 nearest provider 完成前，provider miss 也只能保持已有 Document feedback，不能把 `null` 当作新 selection 清空 caret/selection/lens。这个能力需要 Tinymist/Typst-aware provider 支持 page coordinate -> nearest source target，不能靠 DOM/SVG 文本、手写正则或纯前端几何猜测实现。

结构容器如果包含可定位的普通文本，方向键不能把它永久当成不可进入的原子对象。例如 `#box[Text]`、`#figure(rect(), caption: [Caption]) <label>`、真实 `@preview/theorion:0.6.0` 的 `#theorem[Euclid's Theorem][Body] <thm:euclid>` 以及后续 CeTZ/Fletcher/Theorion/showybox/Touying 中类似的 body/caption/label 文本，都需要同时支持外层 structure selection 和内部 text caret target。关键 fixture 是: `#figure(rect(), caption: [|Caption]) <label>` 按 Left 应先选中整个 `#figure(rect(), caption: [Caption]) <label>`，再按 Right 应回到 caption 内部 `#figure(rect(), caption: [|Caption]) <label>`；同理 `#figure(rect(), caption: [Caption|]) <label>` 按 Right 应先选中完整 figure+label，再按 Left 回到 caption 末尾。`#box[|Text]` / `#box[Text|]` 和 Theorion theorem title/body 也按同一原则处理。也就是说，outer structure selection 必须保存从哪个内部 text boundary 进入；反方向移动恢复到这个内部边界；继续同方向移动则交给 provider 在同一 semantic target 内寻找 origin 后/前的下一个可编辑 text leaf，只有找不到时才从 outer structure 的 source range 外边界离开。Right/Up/Down 也要遵循同一原则: 从当前 selection 自己的边界、return target 和可见子 target 继续导航，不能沿用进入 selection 前的旧 caret/focus 或随机 source offset。

Structure selection 的最小状态应服务于这个行为，而不是保存一堆临时猜测。当前需要记录的是: 当前选中的 source range、进入 selection 前的 `originRange`、origin 是普通 text caret / preview placeholder anchor / 普通 source range 中的哪一种，以及由哪个方向键进入 selection。反方向移动恢复 `originRange`；同方向移动必须把 selected range、方向和 origin 交给 Tinymist/Typst-aware provider，由 provider 在同一个 semantic target 内按真实 text leaf 顺序寻找 origin 后/前的下一个可编辑 text leaf；如果 provider 找不到下一个 leaf，才从外层结构边界离开或进入 placeholder/invisible target 决策。嵌套结构必须按真实 Typst/Tinymist 语义处理: `#rect[Text with #rect[rect text] function]` 里移动到内层 `#rect` 时选中内层结构，不能被外层 content block 吞掉；移动到外层文本边界时才选中外层结构。

Cmd/Primary + Arrow 与普通 Arrow 共享同一套 target resolution，只改变移动粒度或平台约定的边界，不允许绕回源码级随机 offset。也就是说，Cmd+Left/Right/Up/Down 仍必须在 `text span > visible structure selection / invisible part lens-or-code-area > placeholder anchor` 的决策链里移动；跨过结构对象或 invisible source 时，仍要产生 provider-backed selection、invisible lens/code area 或 placeholder，而不是进入半截源码。

Shift + Arrow 是扩选语义，不是“进入结构内部找可编辑文本”。从结构外部 Shift+Left/Right/Up/Down 碰到 `#figure(...) <label>`、`#box[...]`、Theorion theorem、display math、raw/code block 或其它 visible structure 时，应把完整语义结构扩进 selection；从结构内部文本向外扩过边界时，也应提升成完整外层 structure selection，方便 Backspace/Delete、copy/cut、Enter-to-lens 和 undo 处理。这样不会形成 `#figure(re|ct(), caption: [Caption])`、只选中半个 marker、只选中 `#`、或一段不可编译源码碎片的状态。普通文本内部的 Shift 扩选仍可以按字符/词/视觉行工作，但一旦跨到 provider 证明的结构边界，就必须交给 semantic target，而不是继续按 raw source offset 扩。

同一个 structure 内可能有多个甚至嵌套的 `[]` content block 和参数文本，不能只找第一个/最后一个 text leaf。例如 `#figure(table(columns: 3, [项目|], [English], [数值], [A], [sample], [1], [B], [中文], [2]), caption: [中英文 table caption]) <tbl:demo>` 中，Right 应能从 `[项目|]` 移到 `[|English]`，继续按顺序走 `[数值]`、数据行和 caption；Left 也应按相反顺序移动。这个顺序必须由 Tinymist/Typst-aware provider 根据 semantic target 内的可编辑 text leaf 序列和当前 origin 决定，不能靠 `figure`、`caption`、`table`、参数名或 bracket 正则特判。

这类问题不能只靠真实窗口手测发现。每个关键键序都应该有状态级 sequence 回归测试，把真实用户路径拆成明确的 `caret/anchor/selection -> key -> provider target/null -> next state` 断言。例如 `== 结构对象` 连按 Down 要覆盖“空行 anchor pending 时继续 Down 到 `|#rect()` 边界仍走 canonical source + placeholder anchor”；`|#rect()` 按 Right 进入 structure selection 后，要覆盖 Left/Right/Up/Down 仍能从 selection 边界继续产生 anchor/target，而不是因为 input bridge 卸载或 return target 错误而失焦。复杂容器还要补 `#box[|Text]`、`#box[Text|]`、`#figure(rect(), caption: [|Caption]) <label>`、`#figure(rect(), caption: [Caption|]) <label>`、Theorion theorem title/body 的 provider-backed sequence tests，真实 UI 截图只作为补充验收。

`#` 只是进入 code mode 的前缀，不是 Document mode 里的可见结构对象。`#`、`#rect` 这类未闭合 code prefix range 不能成为 structure selection；如果 provider/selection ladder 返回这些短前缀，前端必须忽略它们或升级到包含 `#` 且覆盖完整 expression 的 source range，不能出现 source 只选中 `#`、视觉却像选中整个对象的状态。纯空白 source range 同理不是可导航的结构 selection；Split/Source 可以自由选择空格，但右侧 Document preview 只能尽力显示，不应把空白 range 提升成会卡住方向键的 Document target。

长期上，空标题、空列表项、空段落、连续回车和其它没有真实 glyph 的可编辑空位要靠“有效字符占位符锚点”解决: 在 compile-only preview draft 或 mapping query source 中插入能正常编译并产生真实 source span 的占位内容，用 provider 返回的真实 rendered position 放置 caret/selection；确认用户输入后再按规则替换或删除占位符。占位符只能用于空编辑位，不能用于 `#rect()`、figure、math、package output 这类应选中的 visible structure，也不能用于 `#set`、`#show`、`#let`、`#import`、comment 或 `#pagebreak(...)` 这类 invisible source target。占位符不能进入 canonical source、history、Source/Split 用户文本或复制结果，也不能是 SVG/DOM debug span、前端猜测坐标、普通 ASCII space、`hide` 包裹内容或被 Typst 折叠吞掉的无效空白。NBSP 当前只有第一版有效证据；如果继续研究 U+200B，必须把字面量 `​` 写入 source 验证真实 span，而不是用 `\u{200B}` escape 假设它等价。空行 anchor 的后续方案需要单独验证 `\nNBSP\n` 形态，让连续 Enter 的每个空行都能产生稳定 caret；这个 preview 也只能存在于 compile workspace 或 mapping query，不能进入 canonical source/history。为了让“空行/空格确实存在”有可见反馈，空行 caret 左侧可以显示极轻的小气泡提示前面连续空行数（包括当前行），前置多于 2 个空格时也可以显示前置空格数；这些提示是 Document overlay 状态，不是 Typst content。

删除键也必须遵守同一套 target 边界。例如 `A #rect() B` 中 caret 位于 `B` 前面时，Backspace 不能直接把 `#rect()` 从源码里删掉；第一次 Backspace 应把相邻的结构对象选中并显示 structure selection，让用户看到即将删除的是完整 `#rect()` active range。只有在已有 structure selection、并且 provider 能给出明确 source range、draft 编译和错误恢复路径时，下一次 Backspace/Delete 才能删除或退化该结构。包含内部文本的结构同理: `#box[<caret>ABC]`、`#figure(.., caption: [<caret>Caption])` 或 `#theorem[<caret>Title][Body] <label>` 里 caret 位于内部文本开头时，Backspace 不能静默删除 `[`、`)`、`#` 之类结构 marker；第一步应提升为完整外层 structure selection，再次 Backspace/Delete 才删除或退化外层结构。删除前应先根据当前 target 决定是删除内部 text caret 左侧字符、选中外层结构，还是删除已经选中的外层结构。

### Active edit range

Active edit range 是当前准备编辑的 source-backed 语义范围。它可以来自 caret、selection ladder、双击、非 Option 的扩选快捷键、自动 lens 触发或 Source/Split selection。

它至少包含:

- 所属 file path。
- source range 或 logical insertion range。
- semantic kind，例如 text、inline math、display math、function argument、package output、theorem body、provider coarse block。
- provider-backed rendered boxes 或 caret anchor。
- 当前 editing surface。

Active edit range 是 source lens、Source/Split 浅高亮、Document selection overlay、复制/删除和 undo 事务分组的共同对象。不要让 lens、SourcePane 和 Document selection 各自维护互相不一致的“当前范围”。

### Editing surface

Editing surface 是真正接收源码输入的地方。同一个 active edit range 在不同模式下有不同 surface:

- Document-only: 普通文本 caret 直接在 Document intent 层输入；常见写作 marker `=`, `-`, `+`, `/`, `*`, `_` 和 inline raw 默认走 Document 直接反馈；普通 raw/code block 有 Document code block surface；任意稳定的非折叠 selection 按裸 Enter 打开 selection lens；自动 lens 用于 `$`, `#`, `@` 等 mode switch、代码和语义引用输入。
- Split: 左侧 source editor 是主要 surface 之一，但不是永远的输入焦点。Document selection 变化时，source editor 应定位并浅高亮 active edit range；右侧 Document 有 collapsed caret 时，左侧 source 也要在同一 source offset 显示非交互 mirror caret，即使左侧 source editor 没有焦点。用户点击左侧 source editor 后输入归 Source surface，点击右侧 Document preview 后输入归 Document surface/input bridge。工作区文件树单击 `.typ` 只是在左侧 Monaco source editor 打开对应 source document，双击 `.typ` 才切换 workspace main file 和主 Document 编译入口；这让 imported file/untitled file 可以被查看和编辑，而不会把 Document 主入口意外切走。右侧点击后的键盘、IME、paste、方向键和 selection intent 不能继续被左侧 source editor 默认 focus 截走。若右侧 Document surface 当前是非折叠 selection，裸 Enter 仍打开 selection lens；这不取消左侧 source editor 的高亮和可编辑职责。
- Lens/code-area source editor: 局部源码编辑面是当前 active edit range 的主要 surface。Document preview 负责尽力同步显示对应 rendered selection/caret。Source-only 不再作为用户可切换产品模式。
- Lens: Document-only 下的局部 source editor surface，用于短小、上下文明确、需要实时预览和可取消草稿的范围。

Document-only 与 Split 右侧 Document preview/input bridge 必须共享同一套 Document surface 行为。普通文本输入、IME/composition、方向键、Shift 选区、Enter/Shift+Enter/Cmd+Enter、Backspace/Delete、paste、marker 自动补空格、placeholder anchor、结构 selection、自动/Enter-to-edit lens、Invisible Parts Mode 和错误恢复都不应因为左侧 Source editor 是否可见而分叉。Split 的唯一区别是左侧 source editor 同时可见、可聚焦、可浅高亮 active edit range，并能和右侧 Document surface 双向同步 selection/caret；它不是另一套 Document 编辑逻辑。

Split 左侧 source editor 与 lens/code-area source editor 必须保持普通源码编辑器语义。用户在源码里移动 caret、选择文本、输入、删除、paste、使用补全或修改无效中间态时，不触发 Document target 的“遇结构先 selection”规则，也不因为 caret 经过 `#rect(...)`、`#figure(...)`、`$x$`、`*strong*` 就自动打开 lens 或改成 structure selection。Source selection/caret 同步到右侧 Document preview 只是尽力而为的可视反馈和定位: provider 能映射就显示 caret、selection 或 structure overlay；不能映射也不阻止源码编辑，不把 Document 的自动 selection/lens 规则反向强加给 source editor。

因此 lens 不是唯一编辑机制。它只是没有 Source/Split 编辑表面时，对 active edit range 的局部呈现。

### Preview anchor

Preview anchor 是只用于预览和 mapping 的临时内容。它解决“当前 source offset 没有可见 glyph，但用户需要在这里编辑”的问题。

Preview anchor 的原则:

- 不写入 canonical source。
- 不进入 undo history。
- 不出现在 Source/Split 的用户源码里。
- 只存在于 preview draft workspace 或单次 mapping query 中。
- 必须经过真实 Typst 编译和 provider 映射。
- 必须能映射回原 source 的 collapsed caret offset。
- 必须保持当前结构的真实样式，例如标题大小、列表缩进、当前 `set text` 后的字号。
- 必须有稳定 source offset map: anchor 自己产生的临时 span/bounds 只能用于定位 caret，不能把临时 span 当成用户源码 range。
- 必须可清除: 用户输入真实内容、退化结构、取消 draft 或编译失败恢复时，anchor 不能残留到 committed source、history 或 Source/Split。
- 可以使用占位符号、零宽/极轻 content、临时 show rule 或其它 Typst 表达式，但必须通过 fixture 验证视觉影响、span 稳定性、字体高度、列表缩进和中文/英文混排。

本文档不指定 anchor 的 Typst 表达式。实现时必须用最小 fixture 实测哪种表达式既能产生稳定 span/bounds，又不污染布局。验收标准是行为，不是某个字符串。
当前 NBSP 已用于第一版空结构/空行/trailing-whitespace compile-only anchor；输入空格或 Backspace/Delete 后 caret 落在行尾真实空白后，都必须保留 canonical source 不含 anchor，只在 compile workspace 插入 anchor 来拿真实 span。ZWS 不能仅因不可见就替换。2026-07-05 用真实 `tylina-tinymist` sidecar 把字面量 U+200B `​` 写入 source 验证: 普通空行和普通行尾空格能返回 text position，但 `= ​`、`- ​`、`/ ​: ` 这类 heading/list/term slot 返回 0 个 rendered position；NBSP 在这些 slot 都能返回有高度的 text position。因此 ZWS 不能作为统一 placeholder anchor 替代 NBSP，只能保留为后续普通段落空位的候选研究项。验证 ZWS 时仍必须使用真实字面量 `​`，不能用 `\u{200B}` escape 形式冒充普通文本路径。

### Source lens

Source lens 是 Document surface 下的一种 editing surface。它不是 Source mode 的替代壳，也不是 document-flow 内容。它的职责是: 当 Tylina 无法可靠地让用户只在渲染文档上完成输入、或用户在 Document surface 上对 selection 明确按下裸 Enter 时，用贴近当前位置的轻量编辑面接住这个动作。

Source lens 至少有两类入口:

- 自动 trigger lens: 由当前 caret、输入字符和 source context 触发。例如 Document mode 输入 `$` 创建 inline math，输入 `#` 创建 code/script 输入，输入 `@` 创建 reference 输入，在可附着对象或 selection 后输入 `<` 创建 label chip/lens，或 caret 已在 math/source range 内继续编辑。
- selection lens: 当前 Document surface 中 active edit range 已经是非折叠 selection，用户按裸 Enter 后打开。它覆盖普通文本 selection、inline math、数字、颜色、短字符串、函数参数、包输出文本、theorem body、被 show rule/package 渲染成非代码文本形态的 raw block 等稳定范围。裸 Enter 不能再把当前 selection 替换成换行；需要换行替换时使用 Shift+Enter。

自动 trigger lens 和 Enter-to-edit selection lens 是一等体验，不是 `{}` 按钮的附属功能。按钮式选区 lens 只能算第一版局部编辑入口，不能覆盖 `$` / `#` / `@` 和可附着 `<label>` 这类自然输入流程，也不能成为 Split/Source 里多余的二次入口。

Lens 打开后:

- lens 输入框或局部编辑控件拥有输入焦点。
- Document caret 隐藏或降级为 selection highlight，避免双光标。
- 原 selection 保持高亮。
- lens draft 可以实时编译预览。
- 编译成功只更新 preview，不立即推进 committed source revision/history。
- commit 才形成 source patch history。
- Escape 取消 draft 并恢复原 preview。
- 编译失败只在 lens 附近显示局部错误。
- 离开 lens 时触发 finish: 最新 draft 能编译通过就 commit，不能编译通过就 cancel。不能用旧的成功预览去提交当前 pending 或失败 draft。
- 自动 trigger lens 打开时，触发字符不先写入 committed source、pending preview source 或 history，也不让 Document 进入坏编译状态。当前页面保持触发前的最后成功 preview，触发字符进入 lens-local draft；只有用户在 lens 内继续编辑后，才生成可回滚的 preview draft 用于真实编译/渲染，仍不进入 history。

当前第一版已把 lens editor 的 blur 和 collapsed boundary ArrowLeft/Right/Up/Down 接到统一 finish intent: 可提交时复用 commit 路径，编译失败时复用 cancel 路径，仍在 pending 时等待当前 draft 的最新编译结果，不提交旧成功 preview。真实 Electron/CDP 已验证鼠标点击外部会触发 finish: 成功 draft 提交，失败 draft 取消。Invisible source lens 的 boundary Arrow 会在 lens 关闭后按同一方向继续走 provider-backed Document target resolution，并从 invisible range 外侧开始候选，避免边界再次命中同一 invisible part。自动 trigger lens 例如 `$`、`#`、`@` 和 label lens 在确认、取消或边界离开后也应安排一次 provider-backed Document target resolution；如果提交后的 source 是 `#let`、`#set`、`#show` 这类 invisible part，Document 不应停在没有 caret/selection/lens 的边界，而应像从 invisible lens 边界离开一样继续解析到下一个 text、visible structure、invisible lens/code area 或 placeholder。普通 selection lens 的相邻 Document target 迁移、外部点击新 hit 合并、完整 lens 内 LSP source editor surface 或 rendered preview 双向 caret 同步仍未完成。

自动 trigger lens 的关键边界是“不要先污染 source 再靠编译失败回滚”。在普通 Document caret 下输入 `$`、`#`、`@` 或在可附着对象/selection 后输入 `<` 时，Tylina 应先根据 provider/source context 判断是否进入 math、code/script、reference/citation 或 label 入口；一旦确认需要 lens，就创建 lens-local draft，例如 `$<caret>$`、`#<caret>`、`@<caret>` 或 label chip/lens，而不是把半截 marker 写进主 Document source。主 Document 继续显示触发前最后一次成功渲染；只有 lens draft 编译成功并被确认后，才形成 committed source patch 和 history。Escape、取消按钮、失败后离开 lens 都必须恢复到触发前状态，不留下 `$`、`#`、`@` 或 `<` 的半截源码。Source/Split 左侧 source editor 和 workspace canonical file 也不能显示 lens draft；它们显示的仍是 committed source，只有 lens editor 和 compile workspace 使用 draft source。

自动 trigger lens 还必须把真实 replacement range 当成一等数据保存。`$`、`#`、`@` 触发时的 source insertion/replacement range 应来自当次 provider/caret/placeholder target resolution 的原始结果；后续为了显示 caret 而插入的 preview-only placeholder anchor、重新编译后的 rendered position、或选区高亮状态，都不能重新推断或改写 lens 要替换的 source range。lens preview 和 commit 只能替换这个原始 range；如果出现 `Text\n\n<caret>\n== Title` 中输入 `#let x = 1` 后变成 `#let x = 1== Title` 这类吞掉后续换行的结果，说明 replacement range 或 anchor 状态机错了，不能用“检测下一行是标题就补换行”这类 source-line 特判修补。正确修复是让 trigger lens 持有并测试原始 anchored range，placeholder 只负责提供可见 caret/anchor。

### Lens UI 规格

Lens UI 是写作体验的一部分，必须简洁、美观、克制。它不是 IDE 面板、属性检查器或大块 modal，也不应该靠标题栏、说明文字、重 toolbar 或一排文字按钮解释自己。用户应感觉它只是当前文档位置旁边临时出现的一个轻量输入槽。

Inline lens 优先是一行。例如用户在 Document mode 中输入或编辑 `$x$`，lens 默认在当前公式、caret 或 selection 上方出现一行 `$x$` source 输入；如果上方没有足够空间，再翻转到下方、左右或视口内最近的不遮挡位置。Inline lens 不能切开同一页 SVG，不能制造 document-flow 空洞，也不能挡住正在编辑的 rendered formula/text/object。

多行 lens 按内容自然增高。默认只显示实际需要的行数；超过最大行数后才出现内部滚动条。宽度也应随内容和上下文自适应，短内容保持短而轻；超过最大宽度或可用空间时才自动折行或使用内部滚动。最大行数、最大宽度和折行阈值需要后续用真实 Fletcher/CeTZ/math/code 样例截图确定，不能先写死成未经验证的协议。

Lens 的确认/取消控件固定为两个很轻的浮动圆形 icon 按钮，通常悬浮在 lens 右侧: check 表示确认，x 表示取消。右侧空间不足时可以翻转到左侧或其它贴近位置，但仍应紧贴 lens，不成为独立工具栏。按钮本体只显示 icon；可有 tooltip 和 aria label，但不显示常驻文字说明。

确认规则:

- Enter 或 check icon 表示确认。
- 只有最新 draft 已经真实编译成功时，确认才会提交 source patch 并写入 history。
- 最新 draft 编译失败时，check 处于不可用状态或点击无效，Enter 不应提交；错误只在 lens 附近轻量显示。
- 最新 draft 仍在 pending 时，不能用上一版成功 preview 提交；要么保持 pending，要么等当前 draft 结果再允许确认。

取消和离开规则:

- Escape 或 x icon 表示取消，恢复打开 lens 前的 source、preview、selection/caret 和 history 状态。
- 光标移出 lens、鼠标点击其它位置、输入焦点离开 lens 或用户明确开始别的编辑时，执行 finish: 最新 draft 编译成功则确认，最新 draft 编译失败则像 Escape 一样取消。
- finish 不能把用户困在失败 lens 里，也不能提交当前失败或 pending draft。
- 当前第一版实现已有 blur/boundary-arrow finish intent 和 pending result guard；真实窗口已验证鼠标点击外部时成功 draft 提交、失败 draft 取消。还缺方向键离开后进入相邻 Document target，以及鼠标点击外部时把新 hit 和 lens finish 合并为一个稳定事务。

Lens 打开时，lens 内的 source caret/selection 是唯一输入焦点；Document caret 隐藏或降级为当前 selection highlight，不能出现双光标。Lens 内 source caret/selection 和 rendered preview 的 caret/selection 必须尽量双向同步: lens caret 移动时预览中的位置可被定位；在 rendered preview 中点击或拖选时，也能回到 lens source offset 或 source range。同步必须来自 provider/draft mapping，不能从 SVG DOM 文本猜。

用户可以临时拖动 lens 避开内容。拖动只影响当前 editing session，不写入 source，不进入 history，也不改变 provider anchor。拖动后仍要保持 source/rendered 双向同步。

按钮入口的地位:

- 不作为主路径。主路径是点击/方向键得到 caret 或 selection，selection 状态下 Enter 进入编辑。
- 可以作为临时调试入口或弱 affordance，但不能要求用户必须点击按钮才知道能编辑。
- 如果最终保留，必须只在 active edit range 稳定、且当前没有更自然 editing surface 时低调显示。
- Split/Source 中不需要 lens 按钮；source editor 自身就是 editing surface。

## 光标策略

### 正常文本 caret

普通文本、中文、英文、数学文本里的 caret 继续使用 provider 的 source offset -> rendered positions。Caret 高度来自当前位置文本尺寸，位置来自真实 frame/glyph bounds。

### 空结构 caret

以下位置不能靠相邻内容猜:

- 空段落。
- 连续空段落。
- `= `、`== ` 等空标题。
- `- ` 空列表项。
- `+ ` 空枚举项。
- `/ Term: ` 的空 term 或空 description 位置。
- 空 strong/emph/raw text run。
- 结构 marker 后尚未输入正文的位置。
- 输入中暂时没有可见 glyph 的 composition/draft 位置。

正式机制是 preview anchor:

1. 发现当前 collapsed selection 在真实 compiled source 中无法得到 rendered caret。
2. 在 preview-only source 中向对应 logical offset 插入一个可布局 anchor。
3. 用长期 Tinymist/Typst session 编译 preview draft。
4. 通过 anchor span 或映射表得到真实 page position 和 height。
5. 前端显示 provider-backed caret。
6. 用户继续输入时，输入仍回写 canonical source 的原 offset。

这样空标题 caret 会自然拥有标题字号，空列表 caret 会自然落在列表文本列，连续空段落也能有连续可见编辑位置。若某个 anchor 表达式会改变页面布局、污染 source range、造成 span 不稳定或影响 selection ladder，它就不能作为正式方案。

### Lens 与 caret 的关系

Lens 打开时不显示普通 document caret。原因是用户的真实输入点已经在 lens 内，Document 页面只需要显示被 lens 编辑的范围。

只有 lens 收起或提交/取消后，Document caret 才回到 provider 映射出的 collapsed selection。

结构 selection 没有打开 lens 时也不显示普通 caret。它表示当前 target 是一个原子或块对象；按 Enter、双击或合适的显式命令进入 editing surface。

Enter 的含义由当前 Document target 决定:

- text caret target: Enter 是换行、创建新段落、创建下一条列表项等普通文档输入动作，不能打开 lens。
- text range selection target: 裸 Enter 是编辑当前 active edit range，打开 selection lens；Shift+Enter 才是用一个换行替换当前文本 selection。
- structure selection target: 裸 Enter 是编辑当前 active edit range，打开 selection lens；不能用普通换行替换结构 selection。
- provider coarse target: 裸 Enter 只在 provider 已经给出明确 active edit range 和 editing surface 时可用；否则不执行写入，也不猜测 source。
- text caret target 下 Shift+Enter 也是输入换行，不能被结构 lens 或 source-level 快捷键截走。
- text caret 或普通 source-backed text selection 下 Cmd+Enter 是“向下插入新行并跳到新行”: 在当前编辑位置下方创建可见编辑行/段落并把 caret 放到那里。它不是打开 lens，也不是提交 lens；Windows/Linux 后续可映射到 Primary+Enter，但 macOS 先按 Cmd+Enter 验收。
- 普通 source-backed text selection 下 Shift+Enter 用一个换行替换当前选中的可编辑文本内容: 原选区内容被清空，source patch 插入换行，编译成功后 selection 折叠为新换行位置的 caret。这个规则只适用于可编辑文本 selection；结构 selection 不能在没有明确删除/退化语义时被 Shift+Enter 猜测清空。

方向键、Backspace 和 Delete 也必须由 Document target 决定，而不是简单移动或删除源码字符:

- text caret target: 左右键按当前文本语义移动，Primary+Left/Right 按词或中英文/标点边界移动，Shift 版本扩选；上下键最终应按视觉行和 provider hit-test 移动，当前 source line/column 只能算过渡。Backspace/Delete 删除相邻可见文本或合并可编辑位。
- text selection target: 方向键通常折叠到选区边界，Shift 方向键继续调整 anchor/focus；Backspace/Delete 删除当前 source-backed 文本 range，并在成功编译后显示新 caret。
- structure selection target: 左右/上下键在结构对象、内部可编辑文本 target 和相邻外部 target 之间移动；Enter 打开 lens；Backspace/Delete 删除或退化当前结构对象，但必须先有明确 source-backed range、draft 和错误恢复，不允许只删一个看不见的 marker。caret 紧邻结构对象时，Backspace/Delete 的第一步应先进入 structure selection，而不是直接删除整个对象；已有 structure selection 后再次删除才作用于该完整 active range。再次移动时必须从 selection 自己的方向边界出发，而不是复用进入该 selection 之前的旧 caret/focus。
- empty structure target: `= `、`- `、`+ `、`/ `、空段落、空样式 run 等必须有 preview anchor 或等价 provider-backed 可见编辑位。Backspace/Delete 执行结构退化、合并或删除相邻可编辑位，不删除 anchor 本身，也不能让 caret 消失。
- provider coarse target: 如果 provider 明确返回粗 range，显示 selection 并允许 Enter/lens 或显式切到 Source/Split 编辑该 range；不能画假 caret，也不能用 Backspace/Delete 猜测删除范围。

## Document-level 输入规则

### Typst syntax modes 和内置 marker

Tylina 的 Document mode 默认处在 Typst Markup mode。用户输入的字符要先解释成写作意图，再决定是直接 Document 编辑、打开 lens、进入 Source/Split，还是作为普通字符插入。

核心规则:

- 只在当前 source context 确认为 Markup mode 时，才把 `=`, `-`, `+`, `/`, `*`, `_`, `` ` ``, `$`, `#`, `@`, `<`, `\` 等解释为 Markup marker。
- 在 math lens 中，`_`, `^`, `/`, `\`, `&`, `#`, 字符串、注释等都按 Typst Math mode/source editor 语义处理，不复用 Markup mode 的列表、强调或标题规则。
- 在 code lens、Source mode、Split source editor 中，Typst Code mode 由 source editor/LSP 承接；进入 `#` code mode 后不再要求每个表达式都有新的 `#`。
- 前端按键处理只能产生候选 intent，不能充当 Typst parser。Mode 判断、identifier 边界、label/reference context、completion trigger 和 on-enter 行为要优先参考 Tinymist/Typst source context。
- 实现时优先调研 Tinymist 的 `tinymist-query/src/code_context.rs`、completion fixtures/snippets、`on_enter.rs`、semantic tokens、diagnostics 和 hover/completion 查询；只有 Tinymist 当前拿不到的 UX 状态，才在 Tylina 侧补最小状态。
- 如果 provider 不能确认当前 mode 或 source context，Document mode 应保守处理: 不猜测改写 source；只有 provider 已给出明确 range 时才进入 lens 或 Source/Split 显式源码编辑面。
- `\` escape 会抑制下一个特殊字符的 marker 触发。例如 `\#`, `\$`, `\*`, `\_`, `\@`, `\<` 应优先产生字面字符，而不是打开 code/math/reference/label lens 或样式输入。
- 标识符语法允许 `_` 和 `-` 作为 identifier continuation，因此 `snake_case`, `foo_bar`, `kebab-case`, `_name` 这类上下文里的 `_` / `-` 默认是普通字符，不触发 emph 或列表。

内置 marker 的 Document mode 分层:

这里的分层是强 UX 约束: 常见写作 marker `=`, `-`, `+`, `/`, `*`, `_` 默认不开 lens；`$`, `#`, `@` 这类 mode switch、code/script、reference/citation 输入可以自动开 lens；`<label>` 在可附着对象或 selection 上走轻量 label chip/lens，普通 `<` 仍按字面文本处理；comment/invisible source 通过 chip、invisible strip、source lens 或 Source/Split 找回。

Code expression 的 structure selection / active edit range 必须包含 mode switch 本身。例如 `#rect(width: 40pt)`、`#box[text]`、`#figure(.., caption: [xxxx])`、`#image("asset.svg")`、`#theorem[Title][Body] <label>` 作为可见结构对象被点击、方向键进入、复制、删除、打开 lens 或 Source/Split 高亮时，外层目标 range 应是包含 `#` 的完整 expression，不能只选中 `rect(...)` / `figure(...)` / `image(...)` / `theorem[...]` 函数调用体。只选中函数调用体会丢失 Typst code mode 入口，后续提交、删除和 lens 都容易污染 source。内部 body/caption/content 文本若 provider 能定位，则仍是可进入的 text caret target，不和外层 structure selection 混成同一种状态。

| Typst syntax | Document mode 入口 | 默认 editing surface |
| --- | --- | --- |
| Paragraph break / blank line | Enter、连续 Enter | Document direct edit + preview anchor |
| Strong `*strong*` | `*`, selection + `*`, Cmd+B | Document text style run，不开 lens |
| Emphasis `_emphasis_` | selection + `_`, Cmd+I，或明确边界处 `_` | Document text style run，不开 lens |
| Inline raw `` `print(1)` `` | `` ` `` | Inline raw text run，不开 lens |
| Raw/code block | 行首/空编辑位输入三连 backtick，paste 多行 fenced block，或 source 中已有 raw block | Document code block surface；语言 tag 用轻量浮动编辑框；show-rule/package 输出必要时进入 source lens |
| Link `https://...` | 普通 URL 输入 | 普通文本输入，成功编译后由 Typst 渲染为 link |
| Label `<intro>` | 已有对象后输入 `<`、selection 上加 label，或 provider 判断可附着 label | 轻量 label chip/lens；属于不可见语义 token |
| Reference `@intro` | `@` | Reference lens，带 completion/diagnostics |
| Heading `= Heading` | 行首/空编辑位 `=` | Document heading 输入 |
| Bullet list `- item` | 行首/空编辑位 `-` | Document list 输入 |
| Numbered list `+ item` | 行首/空编辑位 `+` | Document enum 输入 |
| Term list `/ Term: description` | 行首/空编辑位 `/` | Document term-list 输入，必要时 preview anchor |
| Math `$x^2$` | `$` | Inline/block math lens |
| Line break `\` | `\` + Enter/space 或明确 linebreak 意图 | Document direct line break |
| Smart quote `'` / `"` | 普通输入 | 普通文本输入，不开 lens |
| Symbol shorthand `~`, `---`, `->` | 普通输入 | 普通文本输入，由 Typst 渲染符号 |
| Code expression `#rect(..)` | `#` | Code/script lens |
| Escape `\#`, `\$`, `\*` | `\` 后接特殊字符 | 普通字面字符输入 |
| Comment `//`, `/* */` | line/block comment trigger | Invisible source strip 或 source lens |

这个表是 UX 分类，不是 parser 替代品。最终识别仍要依赖 source context、Tinymist/Typst 语法信息、LSP 查询结果和真实 fixture。

### 普通文本

普通字符输入是 document-level insert text:

- 以当前 Document selection 为替换范围。
- 写入 source patch draft。
- 成功编译后 promote 到 committed source。
- 重新用 provider 映射 caret。
- 编译期间不显示旧 caret 误导用户。

### Enter 和连续 Enter

Enter 不是简单“插入一个源码换行符”。它的用户意图是创建下一个可编辑的文档位置。

要求:

- 按 Enter 后 Document-only 必须出现可见 caret。
- Shift+Enter 在 Document 光标模式中同样输入换行，并且必须满足可见 caret 和可达编辑位要求。
- Cmd+Enter 在 Document 光标或普通文本选区模式中向下插入新行并把 caret 跳到新行；它不能被 lens 提交语义或 selection ladder 抢走。
- Shift+Enter 在普通文本 selection 模式中用换行替换当前 selection，等价于“清空选中文本并变成一个换行”，随后 caret 必须落在可见的新换行编辑位。
- 如果单个 `\n` 在 Typst 里不形成用户预期的段落间隔，状态层也必须给出一个可见编辑位。
- 多次 Enter 必须产生多个可达编辑位；用户不能因为 Typst 空白折叠而失去反馈。
- 这些编辑位优先用 preview anchor 表达，直到用户输入真实内容。
- 持久化多个空编辑位需要单独设计和验证；当前文档不假定具体语法。
- 普通 Enter 换行规则只适用于 text caret target。当前是任意非折叠 selection 时，裸 Enter 不表示换行，而是进入 selection lens；只有 Shift+Enter 才能在普通文本 selection 中执行“换行替换选区”。

### 空结构的 Backspace/Delete 和方向键

空标题、空列表项、空术语项、空段落、空样式 run 都是 Document target，不是用户看不见的一串源码字符。

要求:

- Backspace 在空结构正文开始处执行结构退化，而不是删除一个不可见 anchor 字符。
- 当前第一版只覆盖 `= `、`- `、`+ `、`/ ` 空 marker 的 Backspace: 删除 marker 和 marker 后空白，保留缩进，回到普通空 edit position；Delete、连续空段落和 term description slot 仍未完成。
- 空标题退化为普通段落编辑位；如果用户连续 Backspace，可以继续按普通文本规则合并到前一个可编辑位。
- 空列表/枚举项退化为普通段落编辑位；嵌套列表后续需要保留缩进退级路径，但第一阶段不能让 caret 消失。
- 空 term-list item 在 term slot 开头 Backspace 退化为普通段落；在 description slot 开头 Backspace 回到 term slot 或退化，具体规则用 fixture 决定，但必须可见。
- Delete 在空结构位置优先合并或删除后一个可编辑位；不能因为当前没有 glyph 就无反馈。
- 左右移动跨过空结构时，provider/anchor 应返回可解释的前后 caret target；上下移动应按 rendered visual position 重新解析，当前第一版 source line/column 移动只能算临时实现。
- 任何结构退化都必须产生 source patch draft，并在真实编译成功后 promote；失败时恢复上一版成功 preview 和原 caret/anchor。

### `=` 标题输入

在 Document mode 行首或空编辑位输入 `=` 时，用户意图通常是创建标题层级，而不是普通字符。

要求:

- `=`、`==`、`===` 等 marker 应自动维护后续空格。
- caret 位于标题正文开始处。
- 空标题必须通过 preview anchor / 占位符号产生真实文本 span 或等价 bounds，再由 provider 返回标题大小 caret。旧的 marker/相邻行 provider fallback 已删除，不能重新加回来。
- 用户继续输入后，anchor 消失，真实标题文本接管 mapping。
- 左右/上下移动进入空标题时，caret 使用标题 anchor 高度；不是普通正文高度。
- Backspace/Delete 能在 marker、空格和正文之间给出可理解的结构退化行为。

### `-` 和 `+` 列表输入

在行首或空编辑位输入 `-` / `+` 时，用户意图通常是创建列表项或枚举项。

要求:

- 自动补出 `- ` / `+ `。
- caret 位于列表正文开始处。
- 空列表项必须通过 preview anchor / 占位符号产生真实文本 span 或等价 bounds，再由 provider 返回列表正文列 caret。旧的 marker/相邻行 provider fallback 已删除，不能重新加回来。
- Enter 在列表项内应优先创建下一条同类列表项；退出列表的行为后续单独定义，但不能让 caret 消失。
- Backspace 在空列表项开头应退化为普通段落编辑位。
- 左右/上下移动进入空列表项时，caret 使用列表正文列 anchor，不落在 bullet/number marker 上，除非用户显式选择 marker/source range。

### `/` 术语列表输入

在行首或空编辑位输入 `/` 时，用户意图可能是 Typst term list，而不是普通 slash。

要求:

- 只在行首、空编辑位、或明确 selection 上触发 term-list 输入；普通文本中输入 `/` 是普通字符。
- 第一阶段可以把 `/` 解释为 term-list preview anchor，caret 位于 term slot；用户输入 `:` 后进入 description slot。
- 当前第一版实现只覆盖空 term marker: canonical source 是 `/ `，preview-only source 用 `/ NBSP: ` 保持真实 Typst 可编译并返回 term slot caret mapping；description slot、输入 `:` 后的转移和退化行为仍未完成。
- 空 term 或缺少 `:` 的中间态不能污染 committed source；它应该像空标题/空列表一样保持可见编辑位。
- Enter 在 description slot 中创建下一条 term-list item；在空 term item 开头按 Backspace 退化为普通段落编辑位。
- 如果 provider 不能稳定区分 term slot 和 description slot，先进入明确的 Source/Split editing surface 或小 lens，不要猜测替换可见文本。

### `*` 加粗和 `_` 斜体输入

Strong/emph 是 Document 写作结构，默认不打开 lens。它们应该像 heading/list 一样成为自然输入体验，而不是让用户管理一套显式模式。

优先级上，它们应在空标题/空列表 placeholder anchor、Document target/方向键和基础 Backspace/Delete 稳定后推进；可以和 lens UI 美化并行，但不能用 lens 或 Source/Split 显式源码编辑面掩盖普通写作体验缺口。

要求:

- 选中文本后按 `*` 或 Cmd+B，切换 strong；选中文本后按 `_` 或 Cmd+I，切换 emph。
- 光标在普通文本边界处输入 `*`，进入 strong typing attribute；继续输入的文字直接以加粗显示。
- 光标在普通文本边界处输入 `_` 时可以进入 emph typing attribute，但必须更保守: 词内、identifier 内、`snake_case` / `_name` / `foo_bar` 等位置的 `_` 是普通字符。
- 已在 strong/emph 文本 run 内点击或用方向键移动进去时，Document caret 直接继承该 run 的样式；继续输入就是继续编辑该加粗/斜体文本，不打开 lens。
- 再次按对应 marker 或快捷键时，退出或切换当前 typing attribute；这只是文本样式 run 边界变化，不是 source lens。
- 空 strong/emph typing attribute 像空标题/空列表项一样是临时编辑位: Backspace 或 Escape 取消它并回到原普通 caret；点击别处时如果没有输入内容则取消。
- 非空 strong/emph run 中 Backspace/Delete 先删除文本；删空后再按 Backspace 才退化样式 run，不能留下单独未闭合 `*` / `_` 破坏编译。
- 左右移动跨过 strong/emph 边界时，caret 的 current typing attribute 跟随当前位置变化；上下移动按 rendered visual target 重新解析，不用 source offset 猜样式。
- Typst source 最终仍是 canonical；具体是用成对 marker、函数调用还是其它 source patch 形式，必须由 fixture 验证后决定。

### Raw / code 输入

Raw 是 Typst 的代码/字面文本基础。Tylina 需要把 inline raw、普通 raw block、以及被 `show raw` / package 改写后的 raw block 分开处理。

要求:

- 在普通 text caret 下输入 `` ` ``，进入 inline raw typing attribute；继续输入显示为 monospace/raw 风格。
- 再次输入 `` ` `` 或确认当前 raw run 时结束 raw；空 raw run 取消时不污染 committed source。
- Backspace 在空 raw run 开头取消 raw；非空时先删除 raw 内容。
- 单行 inline raw 默认不打开 lens，体验应接近 strong/emph typing attribute，只是 caret 继承 monospace/raw 样式。
- Inline raw 中输入 backtick、换行或 paste 复杂内容时，不能留下无法闭合的 raw；应升级为 raw/code source lens、Source/Split，或由 source patch 选择更长 delimiter，具体规则用 fixture 验证。
- 在行首、空编辑位或 paste 中出现三连 backtick 时，进入 raw/code block surface。它是 Document 中的块级编辑区，不是默认弹大型 lens。
- Raw/code block 的代码正文优先在原 Document 区域直接编辑: monospace caret、行内 selection、多行 selection、Tab/缩进、paste、Backspace/Delete、undo/redo 都作用于 raw text source。
- 语言 tag 不是正文。它应显示为贴近 code block 顶部或左上角的轻量浮动语言编辑框/小 chip，可点击编辑、completion、清空；不占据源码正文 caret。
- 语言 tag 必须按 Typst raw 规则处理: 三连 backtick 后到第一个 whitespace 的文本是语言 tag，当前 Typst 对 tag 字符集有限制；`C++` 等不能被当前语法直接当完整 tag 时，应使用 `#raw(..., lang: "C++")`、`#set raw(lang: ...)` 或后续 fixture 确认的 source patch，而不是猜测写坏 fence。
- 普通 raw/code block 的 rendered code 文本如果 provider 能给 raw text line/column mapping，点击和方向键应显示 code caret 并直接编辑；line numbers、语言 tab、边框、背景和高亮装饰不是可编辑文本。
- 如果 `show raw`、Codly、Zebraw 等 package 仍能保留可解释的 raw line/column mapping，Tylina 可以允许在 rendered code text 上原位编辑；装饰参数、行号、highlight 配置通过 source lens/Source/Split 编辑。
- 如果 show rule 或 package 把 raw block 转成不再像代码文本的输出，例如 Mermaid 图、DSL 渲染结果、复杂 figure，点击时默认显示整个 raw block 或最小可解释 source range 的 selection；Enter 打开 raw block lens 或 Source/Split，而不是在图上硬画假 caret。
- Mermaid 体验应接近 Markdown fenced code: 通过 `show raw.where(block: true, lang: "mermaid"): it => mermaid(it.text)` 或等价 package pattern，用户写 `mermaid` raw block，Document 显示图；需要编辑时打开同一个 raw source 的 Mermaid lens/code block editor。
- Existing raw content 被点击时，若 provider 能定位到 raw 内容内部，就显示 raw/code caret 并直接编辑；否则显示 selection 并按 Enter 打开 lens。

### Link、label 和 reference 输入

URL、label、reference 都是轻量 markup，但用户意图不同:

- URL 输入默认按普通文本处理。Typst 能识别的 link 由编译结果呈现，Document caret 继续按普通文本移动。
- `@` reference 适合自动打开 reference lens，提供 label/citation completion、hover 和 diagnostics；draft 未能解析时不污染 committed source。
- `<label>` 通常不产生可见正文，属于语义 token。用户在已选对象后输入 `<`，或在对象尾部输入 label 时，应显示轻量 label chip/lens；提交后它进入 source，但 Document mode 默认不显示常驻文本。
- 普通文本里的 `<` 不应被过度拦截。裸 `<` 在 Typst markup 中可以作为字面文本正常编译，所以默认按普通字符输入；只有 provider/source context 能证明当前位置适合 label，才触发 label chip/lens。
- 如果用户在可附着 label 的上下文明确想输入字面 `<...>`，编辑层可以通过 `\<` 或等价 source patch 表达字面文本；这应是消歧手段，不是所有 `<` 的默认行为。
- Label 是被附着对象的一部分。比如 `$ x + y $ <math>` 的 active edit range、copy/delete/source highlight 和 Source/Split 定位应能覆盖公式加 label 的整体对象；只编辑公式内容时可以聚焦 math body，但不能在语义范围上丢掉 `<math>`。
- Backspace 位于 label/reference chip 之后时，第一次可选中该 chip，第二次删除；方向键经过 chip 时显示短暂高亮，让用户知道这是一个 source-backed token。

### `\` linebreak 和 escape

Backslash 同时服务于 linebreak 和 escape。它必须先用于避免误触发 marker。

要求:

- `\#`, `\$`, `\*`, `\_`, `\@`, `\<`, `` \` `` 等应插入对应字面字符，不触发 code/math/style/reference/label/raw。
- 用户显式输入 linebreak 时，Document mode 插入一个可见换行位置，caret 位于换行之后。
- Backspace 删除 escaped literal 时，应按用户感知删除一个字面字符；内部是否删除两个 source 字符由 source patch 层处理。
- Backspace 位于 linebreak 之后时，应删除该 linebreak 并把前后内容自然合并或回到上一可编辑位。
- 如果 `\` 后续字符还没确定，pending draft 必须保留上一版成功 preview，不把不可解释的半截 escape 提交到主 source。

### Comment 输入

Typst comment 不渲染正文，所以它不属于普通 visible text 编辑。

要求:

- 在 Document mode 输入 `//` 或 `/*` 时，如果上下文确认是 comment 意图，打开 invisible source strip 或 source lens，而不是把 comment 当作可见正文。
- line comment 提交后应归入 invisible parts；用户按 Option/Alt 显示 invisible parts 时可以重新编辑。
- block comment 可以多行，默认用 source lens 或 invisible strip；过长时进入 Source/Split。
- Backspace/删除 comment chip 或 invisible strip 时必须是 source-backed 操作，不从 rendered text 反推。
- 普通文本中的 `/` 或 `*` 不应因为 comment 规则被误拦截；只有连续触发且 source context 合理时才进入 comment 输入。

### Inline math

Inline math 第一阶段不要求完整公式 WYSIWYG，但必须有自然的 Document-only 输入体验。用户在 Document mode 输入 `$` 时，期望是在当前位置开始数学输入，而不是把一个可能破坏编译的 `$` 直接塞进 committed source。

要求:

- 在合适的文本位置输入 `$` 应自动打开单行 inline math lens。
- 自动打开时，canonical source 暂时不变；lens draft 初始化为 `$<caret>$`，页面保持输入 `$` 之前的成功 preview。
- 如果 caret 已经位于可识别的 inline math source range 内，点击或继续输入应优先进入该 math range 的 lens，而不是把它当普通文本乱改。
- 数学对象的 source range 不能只看可见公式本体。`$ x + y $ <math>` 这类带 label 的公式应作为一个 source-backed math object 识别；Document selection、Source/Split 高亮、copy/delete 和结构 lens 都要知道 trailing label 属于该对象。
- Lens 锚定在当前 caret 或 math range 附近，默认克制地出现在上方；实时渲染结果贴近 lens 显示，但不改变 SVG 页面布局。
- 用户可以继续输入成对 `$` 或数学内容；具体 canonical source 形式必须由 Typst fixture 验证后确定，文档不提前承诺某个字符串规则。
- Math lens 内按 Typst Math mode 处理 `_`, `^`, `/`, `\`, `&`, `#`, 字符串、注释、symbol shorthand 等，不复用 Markup mode 的 strong/emph/list 规则。
- Draft 可以暂时不可编译。不可编译时保留上一版成功预览，并只在 lens 附近显示局部错误。
- Lens source caret 与 rendered math preview 尽量保持双向同步；点击 preview 中的数学内容应能定位回 lens 内的 source offset 或最小可解释 range。
- Enter 确认并把本次数学输入作为一个 source patch 写入 history；Escape 取消并恢复原 caret/preview。
- 提交或取消后，Document caret 重新通过真实 provider 落位到数学内容之后或原位置。

### `#` code/script trigger

在 Document mode 的普通 text caret 位置输入 `#` 时，用户通常是在创建 Typst code/script，而不是想让页面进入不可编译状态。

要求:

- 输入 `#` 应自动打开单行 source lens，draft 初始化为 `#<caret>`。
- `#` 不先写入 committed source；Document 保持输入前的成功 preview。
- 用户继续输入函数调用、变量、`set` / `show` / `let` / `import` 等 source 内容时，lens 用 draft 编译提供实时反馈。
- Lens 内进入 Typst Code mode 后，不要求每个后续表达式再写 `#`；`[ ... ]` content block 可以回到 Markup mode，`$...$` 可以进入 Math mode，这些由 lens/source editor 的语法高亮、completion 和 diagnostics 表达。
- 如果 draft 编译成功，Enter、check icon 或成功 finish 才把它作为 source patch 提交。
- 如果 draft 编译失败，错误留在 lens 附近；Escape、x icon 或失败 finish 取消并恢复输入前 caret/preview。
- 如果 source 内容变成长块或多行结构，lens 从单行自然扩展为多行 lens，遵守最大行数和不遮挡规则。

### Table、figure 和容器块

Table、figure、theorem/showybox/Touying body 这类结构都应按“容器 + 可编辑内容 + 结构参数”处理。用户不应该因为内容在容器里，就失去普通文本编辑体验；也不应该在非文本结构上看到假 caret。

要求:

- Table cell、figure caption、theorem/showybox/Touying body 内的普通文本，如果 provider 能定位到真实 source range，单击后显示 text caret 并直接编辑。
- 点击 table 边框、行列分隔、空白装饰、figure 图片主体、figure/table 外框、caption 之外的非文本区域时，显示结构 selection，不硬画文本 caret。
- Selection ladder 应能从 cell text -> cell content -> row/column 或 table body -> table call，figure caption text -> caption content -> figure body/caption -> figure call 逐层扩展；每层都要有可见范围变化。
- 简单文本修改走 Document direct edit；caption 短文本、单个 cell 内容、数字/颜色/短参数可以用小范围 lens；列数、行结构、cell span、align、stroke、image path/width、figure placement 等结构参数优先用 source lens 或 Source/Split。
- 如果 table/figure 被 show rule 或 package 改写，不能从可见排版反推 source；能定位普通文本就编辑文本，不能定位时显示最近可靠结构 selection 并进入 lens/Source。
- Copy/delete 作用于当前 selected source range。删除一个 table cell 文本、删除一行/列、删除整个 figure/table 是不同 selection 层级，不能混成一个动作。

### Paste

Paste 是 document-level replacement:

- collapsed caret 时插入文本。
- range selection 时替换选区。
- 第一阶段只要求 `text/plain`。
- 富剪贴板、Markdown/LaTeX/Typst 转换另行设计。
- 不能从 SVG DOM 读取文本来决定剪贴板内容。

## Selection 策略

当前 selection 不能只停留在 Source/Split selection 回写和快捷键扩选。Document mode 需要自己的 selection 交互。

### 必须支持的 document selection

- 单击: collapsed caret 或结构 range。
- 拖拽: 从 anchor page point 到 focus page point，解析为 source range，再显示 provider-backed selection boxes。
- Shift+点击: 从当前 anchor 扩展到新 page point。
- Shift+方向键: 扩展 selection，而不是只移动 collapsed caret。
- 双击: 选择词、中文连续文本片段、数学 token 或最小可编辑文本片段。
- 三击或等价操作: 选择段落、列表项、标题正文或块。
- 扩选: 通过 provider-backed selection ladder 每次扩大一层。
- 缩选: 回到上一层 selection，不能只有扩大没有撤回。

这些入口都应共用同一个 Document selection state。快捷键可以存在，但不能是唯一入口。

### Selection ladder

Selection ladder 的用户语义是“选择更大的自然结构”。它不是 AST 调试功能。

每次扩选都必须有可见范围变化。候选范围按从小到大的自然结构排序:

- 当前词或 CJK 片段。
- 当前 inline 内容。
- 当前句子或段落。
- 当前标题正文、列表项正文、数学块正文。
- 当前函数参数、content block、table cell、figure caption。
- 当前 table/figure/theorem/showybox/CeTZ/Fletcher/Touying 等可定位结构。
- 必要时进入 provider-backed 完整函数调用 range 或 Source/Split 显式源码编辑面。

如果 provider 只能给粗 range，也要用 selection boxes 清楚显示粗范围，不能画成细 caret。

### Selection 与 clipboard/delete

Copy/cut/delete/paste 都作用于当前 Document selection:

- 文本 selection 第一阶段复制 `text/plain`。
- 结构 selection 第一阶段复制 source-backed plain text；富剪贴板另行扩展。
- Cut/delete 通过 source patch draft 执行。
- 成功编译后清空或 remap selection。
- 失败时保留旧 preview 和 selection，并显示局部错误。

## Source lens 策略

### 自动触发原则

Lens 的出现应由当前输入上下文自然触发，而不是只靠鼠标点击按钮。

优先级:

- 能确定是普通文本、标题 marker、列表 marker、Enter 新编辑位时，走 document-level direct edit 和 preview anchor。
- 能确定是结构化小范围输入，但直接 WYSIWYG 不可靠时，自动打开 trigger lens。
- 已有非 collapsed selection 且 source range 稳定时，提供选区 lens。
- Provider 不能证明 source range 或 draft mapping 时，不假装直接编辑；只有 provider 明确给出 coarse target 时才显示粗 selection、lens 或 Source/Split 显式源码编辑面。

### 自动 trigger lens

适合:

- inline math。
- `#` 开头的短 Typst code/script 输入。
- `@` 开头的 reference/citation 输入，需要 Tinymist label/citation completion、hover 和 diagnostics。
- 对象或 selection 后的 `<label>` 创建；普通文本里的裸 `<` 不触发 lens。
- 短 raw/code 或后续确认需要局部 source 输入的 inline 结构；块级 raw/code 默认先走 Document code block surface，除非 show rule/package 输出无法原位编辑。
- 暂时不可编译但用户明显正在创建的短结构。

自动 trigger lens 的验收重点:

- 输入触发后立即可见，不要求用户先手动打开。
- 触发字符进入 lens-local draft，不先写入 committed source，不让 Document preview 进入坏编译状态。
- 单行输入优先，视觉上像写作中的临时输入槽，而不是 IDE 面板；例如 inline math 初始化为 `$<caret>$`，code/script 初始化为 `#<caret>`，reference 初始化为 `@<caret>`。
- Lens 默认位于当前 rendered formula 或 caret 上方，并且不能遮挡正在编辑的公式。
- 实时预览和局部错误都在 lens 附近。
- Enter 或 check icon 确认，Escape 或 x icon 取消；离开 lens 时按最新 draft 编译结果确认或取消。裸 Enter 在任何 source lens 中都只表达确认，不因为 lens 是多行就插入换行；最新 draft 不能提交时不应产生原生 textarea 换行。
- Lens 内普通方向键先在 lens source editor 中移动 caret/selection；当 caret/selection 已经处于 lens 边界并继续向外移动时，Left/Right/Up/Down 可以切回相邻 Document target。这个离开动作等价于 lens 失焦 finish: 最新 draft 编译成功则确认并回到相邻 caret/selection，编译失败则按 Escape 取消并恢复打开 lens 前的 Document 状态；pending 时不能用旧成功结果误提交。
- Lens 内 Cmd+Enter 不提交，而是在 lens draft 中向下插入新行并把 lens caret 跳到新行；Shift+Enter 也插入换行，因为普通 Enter 在 lens 中保留给确认。旧的 Cmd/Ctrl+Enter 提交行为不符合最新设计；当前已有 renderer 单元测试保护裸 Enter / Shift+Enter / Cmd+Enter 的分流。
- Invisible source lens 通过 Enter/check 确认后，默认向下离开当前 invisible target 并重新走 `text span > visible structure selection / invisible part lens-or-code-area > placeholder anchor`。如果 invisible part 已在文档末尾，是否自动创建下一行或只显示 placeholder anchor 仍需真实 Typst 编译/mapping 验证，不能在未验证前静默写入 source newline。
- 提交前不推进 committed source revision/history。
- Source caret/selection 与 rendered preview caret/selection 的同步必须通过 provider/draft mapping 验证。

### 选区小范围 lens

适合:

- 短文本。
- 数字。
- 颜色。
- 字符串。
- 短 inline math。
- 单个函数参数。

选区小范围 lens 应贴近 selection，不遮挡正在编辑的字词。当前 `{}` 按钮打开局部 source editor 的实现属于这一类的第一版，不代表自动 lens 或 Enter-to-edit selection 完成。

### 中等块 lens

适合:

- display math。
- raw/code block 被 show rule 或 package 转换后的输出，例如 Mermaid/mmdr diagram、Codly/Zebraw 高度装饰 code block。
- table cell/caption 短文本、短 table/figure 结构参数。
- theorem body。
- figure caption。
- 短 figure。
- 较小 CeTZ/Fletcher/Lilaq/cetz-plot/Touying 文本参数。

中等块 lens 可以放在页面 overlay 的空余区域。文档内容不被切开，selection 保持高亮。

中等块 lens 的尺寸规则:

- 初始高度按内容行数自适应，刚好容纳当前短块。
- 超过最大行数才出现内部滚动条。
- 默认位置必须避开 active edit range；用户可以临时拖动。
- 拖动后仍要保持 source caret/selection 与 rendered preview 的同步，不因为 overlay 位置变化而改变 mapping。

Theorion、showybox、Touying slide body 这类带样式容器要优先区分“容器”和“容器内文本”。如果用户单击的是容器内普通正文，并且 provider 能定位文字 source，就应该显示普通 text caret 并允许直接编辑；只有用户双击、selection ladder、非 Option 的扩选快捷键、点击非文本装饰区域或 provider 只能给粗范围时，才进入 body/container selection 或 lens。

### 大块结构的显式编辑面

适合:

- 长 CeTZ canvas。
- 长 Fletcher diagram。
- 长 theorem。
- 长 table 或复杂 figure/table 结构。
- 长 Touying slide。
- 长脚本或复杂宏。
- 跨页、跨文件、大范围 selection。
- provider 无法给出稳定局部范围的输出。

这类情况进入 Source/Split 或简化 source panel，但必须定位到当前 range，并保留返回 Document mode 的上下文。

## Source editor 和 LSP 策略

Source/Split 和 lens 都需要源码编辑能力，但不应该各自实现一套语言服务。目标是一个共享 source editor surface:

- Split 左侧和 lens/code-area 使用完整 source editor；Source-only 不再作为用户可切换产品模式。
- Lens 使用同一 source editor 能力的轻量实例或嵌入形态，只加载当前 active edit range。
- Active edit range 在 Source/Split 中表现为浅高亮和滚入可见，不需要额外 lens 按钮；如果当前输入焦点仍在 Split 右侧 Document surface，裸 Enter 仍按 Document surface 规则打开 selection lens。
- Source editor 的 selection/caret 改变只能作为普通源码编辑器状态，最多驱动右侧 preview 的被动 mirror overlay；不能写入 Document target 状态机，也不能触发 Document 的 structure selection、source lens、invisible part lens/code area 或 placeholder anchor。Document target 改变时，可以同步到 source editor 的失焦 decoration/caret mirror。
- Source editor 的同步是弱约束: 它可以把普通 source selection/caret 映射到右侧 preview，但不能要求左侧源码用户遵守 Document target 状态机。源码中允许出现暂时不可编译、未闭合 marker、跨结构 selection 和任意文本编辑；右侧 preview 在失败或无法映射时应保留上一版成功预览、显示轻量反馈或清除无法证明的 overlay。
- 第一版 Monaco active range decoration 只在 Source editor 失焦时显示 Document/其它 surface 的 provider-backed source range: 非折叠 range 浅高亮，collapsed range 显示非交互 mirror caret；此时 Monaco native selection 只能收敛为 collapsed caret，不能把完整 mirror range 也作为 Monaco 原生 selection 显示出来。当 Source editor 获得焦点时，必须清除 decoration，让 Monaco 原生 caret、selection 和 IME 接管。这个 decoration 不是 source mapping provider，也不能用 DOM/文本匹配生成 range。

Split 左右布局也是 view state，而不是 source state。第一版 Source/Document 分隔线已经可以用 pointer 或键盘调整 source pane ratio，并持久化为本地 view preference；拖拽不应写入 Typst source/history，也不应切换当前 active editing surface。后续 active range decoration、scroll sync、lens/Invisible strip 与 Source/Split 的联动仍要复用同一套 source editor primitives。

Workspace UI 也要按 document-first 设计，而不是做成 IDE 左侧 explorer 的复制品。默认写作界面仍以 Document 为主；左侧 workspace 区域是可收起的低打扰侧栏，形态接近 Typora 的文件/工作区列表。第一层不是文件树，而是 Workspaces/Recent: 最近打开过的 workspace 文件夹、单独打开的 `.typ` 文件和 Tylina 草稿都在这里出现；Recent 列表末尾保留一个隐形无边框 action slot，默认不显示文字、边框或底色，鼠标移入或聚焦时只浮现两个克制的纯 icon: 新建 Untitled，以及统一打开 `.typ` 文件或目录。草稿和单文件项在列表里都显示名称、路径和摘要内容，例如第一行真实文本；workspace 项显示文件夹标题和具体路径，不造假摘要。只有真实 workspace/project 会进入 Files/file tree；单文件和 Draft/Untitled 永远不进入 Files 视图，也不显示假文件树。选择真实 workspace/project 后才显示该 workspace 的轻量 file tree；单击 `.typ` 只打开/聚焦源码编辑面，双击 `.typ` 才切换当前 main file。打开项目后文件树帮助切换 main file、资源和依赖；草稿先作为 Tylina 管理的单 `.typ` virtual workspace 工作，后续用户保存或另存为后才进入真实目录，并从草稿集合移出。这个 UI 必须服务 Monaco/Tinymist model: workspace root、file path、URI、main file、memory files/resources、package cache 和 source revision 都要有清晰状态，不要只为视觉上像文件树而维护另一套不可编译的 UI model。

Workspace 持久化必须有可审计、可删除的边界。最近列表、draft autosave/recovery、view preference 和真实文件保存不能散落在不可控缓存里。草稿应设计成多 Draft collection，而不是单个 `/untitled/main.typ` 假文件: 每个 Draft 只允许是一个 `.typ` 文档，需要 stable id、source、可选 title、创建/更新时间、dirty/saved 状态和最近访问顺序。stable id 只用于路径和唯一键，不应作为 UI 标题展示；默认 title 在 metadata 中为空，UI 按当前语言 fallback 显示 `Untitled`、`未命名` 或其它本地化文案，后续用户改名后才把 title 写进 metadata。应用退出或重启后未保存的 Draft 仍应恢复，只有保存、另存为、`Cmd+S` 或后续菜单里的明确保存动作才把它落到真实 `.typ` 文件；保存成功后该项从 Draft collection 移出，侧栏必须能删除不需要的 Draft。第一版持久化根目录是 Tylina 自己的 app data 目录，例如 `~/Library/Application Support/Tylina/v1/`: `settings.json` 保存低频用户设置，`recent.json` 保存最近工作列表和非 Draft workspace snapshot，`drafts/<YYYYMMDD-HHMMSS>/main.typ` 保存 Draft source，同目录 `metadata.json` 保存 Draft 标题、时间和入口信息。`metadata.json` 只属于 Tylina Draft；普通单 `.typ` 文件和真实 workspace 目录绝不写旁路 metadata，只在 `recent.json` 记录入口。真实文件 workspace 的 autosave 只把同一份 canonical source/resource state 写回对应磁盘文件，不改变 “Typst source 是唯一真实数据源”；Draft autosave/recovery 也是一个明确的 virtual workspace state，不是隐藏的第二份文档。

当前已有第一版 workspace sidebar UI/main-file switch/Recent 纵向切片: 侧栏由右上角按钮打开/关闭，收起时左侧没有常驻 rail 或重复展开入口，Document-only 默认保持清爽；展开后先显示 Workspaces/Recent，recent 项覆盖 workspace 文件夹、单独打开的 `.typ` 文件和 Draft。Recent 行本身就是打开入口，当前已打开的 Recent 行不可再点开自己；新建 Draft/Untitled 不占一整条文本列表项，而是 Recent 列表末尾的隐形无边框区域，hover/focus 后与统一打开入口一起浮现为两个纯 icon；统一打开入口接入真实 Electron dialog，可打开 `.typ` 文件或目录，打开目录成功后侧栏进入 Files，打开单文件则保持 Workspaces。Recent 默认按最近编辑时间排序；后续可以提供克制的排序选项切换到创建时间、名称或类型，名称/类型相同再按最近编辑时间兜底。recent workspace/file/Draft 点击会重新扫描目录、读取文件或读取 Tylina Draft。当前 Recent model 会为 Draft/单文件显示标题、路径和第一行内容摘要，workspace 则显示文件夹标题和路径。当前 Files 视图只属于真实 workspace/folder，单文件和 Draft 不进入 Files，也不显示假文件树；真实 workspace 下方显示轻量 file tree 和 resources，双击 `.typ` 文件通过 editor state 切换当前 main file，非 `.typ`/resource 不会被当作 main file。第一版持久化写入 Tylina app data `v1/settings.json`、`v1/recent.json` 和 `v1/drafts/<id>/...`；删除这些文件会重置设置、最近列表或 Draft recovery。Document-only 和 Split 右侧 Document surface 继续复用同一套 Document 编辑逻辑，Source-only 不再作为用户模式入口。这还不代表目录 workspace 的 nullable/no-main 状态、Save/Save As、真实磁盘 autosave、资源/字体/package cache 编辑保存、diagnostics workspace 归属或真实窗口级文件树 UX 验收完成。

第一版 chrome/侧栏视觉已经按 Typora-like Zen mode 收敛，但仍要继续接近原生 titlebar: 文档标题属于窗口 titlebar/chrome，而不是 Document 内容顶部或 preview 上方的醒目 UI；如果 Electron/macOS 原生 titlebar 能承载标题、状态下拉和右上角控制，应优先使用原生能力，短期不能时也不要把标题画成文档顶部视觉焦点。右上角只放侧栏开关和 Document/Split 切换，使用图标组件而不是手画 CSS icon；这些按钮静默时不可见，鼠标靠近标题栏/右上角、控件 focus-visible 或正在交互时才淡入。侧栏顶部左侧是 Workspaces/Files/Outline 三个低打扰切换 icon；Workspaces 是最近工作列表，Files 是当前真实 workspace/folder 的轻量 file tree，单文件和 Draft/Untitled 不进入 Files，Outline 先保留 Tinymist `documentSymbol` 空状态而不造假 outline。新建草稿和统一打开 `.typ`/目录入口位于 Recent 列表末尾的隐形 hover slot，而不是标题栏或 footer；侧栏底部不保留常驻按钮或 `Documents` 文本。这只是 chrome/侧栏第一版视觉和结构，不代表统计入口、标题 popover、Tinymist outline 内容、多草稿 collection 或完整文件体验完成。

LSP 能力原则:

- 优先复用 Tinymist 的 language service 能力，包括 diagnostics、completion、hover、signature help、document symbols、selection ranges、semantic tokens、references/definition 等。
- 第一阶段先接 diagnostics、completion、hover、signatureHelp、documentHighlight、definition、references、document symbols、selection ranges、rename、formatting、code action 和 semantic tokens 的真实通道；rename 第一版只承诺 `prepareRename`/`rename` 与 WorkspaceEdit text edits，formatting 第一版只承诺 document/range formatting request 与 TextEdit 映射，signatureHelp 第一版只承诺 Source/Split 中按 Tinymist trigger characters 调用真实 `textDocument/signatureHelp` 并映射 response；documentHighlight 第一版只承诺真实 `textDocument/documentHighlight` 通道和 Monaco 映射，当前真实 smoke 只验证 Tinymist loop/break 相关高亮，不代表变量引用高亮质量。formatter 质量/配置、复杂 code action edit、workspace outline UI、Document selection ladder 集成、lens 内参数提示 UX 和语义高亮质量可以后续分层进入。
- Lens 内也应能拿到合适的补全和 diagnostics，但 diagnostics 必须局部显示，不变成常驻全局面板。
- Completion/hover 的位置必须基于当前 file path 和 source offset。Lens 如果只编辑局部 range，也要能映射 lens-local offset 到 workspace source offset。
- Split/Source 中的 diagnostics 可以显示在 source editor 内或轻量 gutter/underline；Document-only 中的错误仍贴近当前 editing surface。
- 没有错误时，不显示常驻 diagnostics/status，也不让 LSP chrome 抢走 Typora-like 写作感。

实现选择默认按 Monaco 路线推进。Textarea 只能算第一版 scaffold，不能长期承载 Source/Split 或 lens 的源码编辑体验；只有 Monaco spike 证明在 Electron、IME、局部 lens editor 或 Tinymist LSP transport 上有明确硬阻碍时，才回头评估其它 code editor。`local/typesetter` 使用 GTK `sourceview5`，不直接复用 UI 技术栈，但它证明 Source editor 应该把 completion、hover、diagnostics、formatting、search、快捷键、UTF-8 byte offset 转换和 Typst system/LSP 查询作为同一编辑表面的职责来设计。`local/monaco-editor/monaco-lsp-client` 展示了 Monaco model 与 LSP open/change/close、range/position 转换和 language feature 注册的参考形态，但它仍是 alpha 参考，接入前必须做最小 spike。

Workspace/sidebar UX 要服务 Typora-like 写作，而不是把项目管理变成主界面。Document-only 默认非常清爽；侧栏开关的主入口放在右上角，不在左侧常驻额外展开按钮或重复入口。默认侧栏收起；展开后第一层是 Workspaces/Recent 列表，记录最近打开过的 workspace 文件夹、单独 `.typ` 文件和 Tylina 草稿；Recent 列表末尾的 hover slot 只保留两个居中 icon: 新建草稿和统一打开 `.typ`/目录。只有真实 workspace/folder 才显示 Files/file tree；单文件和 Draft/Untitled 不进入 Files。选择真实 workspace 后才显示该 workspace 的轻量 file tree；单击 `.typ` 只打开/聚焦到源码编辑面，双击 `.typ` 才切换当前 main file。目录 workspace 的目标体验是打开目录后可先没有 main file，Document 区域为空，用户双击 `.typ` 后才设置 main file 并开始主预览；这需要 workspace/session/editor-state 支持 nullable/no-main 状态，不能用“默认随便选一个 `.typ` 但 UI 假装没选”来取巧。草稿、autosave/recovery、最近列表和真实文件保存的持久化文件/目录必须有明确边界，后续如果设计不对可以直接删除或迁移，不能把状态散落在难以审计的缓存里。autosave 不改变 source-as-truth 原则: 未保存草稿也是 workspace source 的一个明确状态，保存到真实文件只是把同一份 source state 持久化到磁盘。

Typora 的 chrome 克制程度是参考目标: 空文档时正文区域几乎全白，顶部只保留系统菜单、窗口 titlebar 中的文档标题/状态和右上极少的统计/视图入口。标题可下拉打开很小的 popover，用来编辑名称、标签和位置，popover 不变成大型属性面板。Tylina 的草稿标题、保存位置、侧栏切换、统计入口、Document/Split 切换等控制都应属于窗口 title/chrome 栏，而不是浮在正文上的工具按钮，也不应在文档内容顶部额外画一个居中标题。默认隐藏复杂工作区管理，只在用户主动打开时显示，不要把常驻 toolbar、IDE explorer、状态栏或大块设置面板放进 Document-first 默认界面。title/chrome 控制区要接近 Zen mode: 静默时隐藏，鼠标靠近标题栏/右上角区域、控件获得焦点或正在交互时才淡入；鼠标离开并安静一小段时间后淡出，不在写作时常驻抢注意力。

Monaco/Tinymist LSP spike 的最低验收:

- Source/Split 左侧不再依赖裸 textarea 作为产品源码编辑器入口；它有独立 source editor adapter，能设置 file path、source text、selection/caret、decorations 和 diagnostics。
- Tinymist LSP 或等价 language-service bridge 必须同时支持两条入口: 新建 Tylina Draft 的 virtual workspace，以及打开项目目录后的真实 workspace/project model。Draft 是 Typora-like 产品的必要能力，可以使用 `untitled://` 技术 URI，但产品内部 source path 应是可审计的 `/drafts/<id>/main.typ`，磁盘落到 Tylina app data `v1/drafts/<id>/main.typ`；不能长期围绕单个 `/untitled/main.typ` 假文件工作。接入前或同步推进的基础工作区能力包括: 新建 Draft、打开/创建项目目录、workspace root、可切换 main file、文件树、真实文件 URI、import/include/resource 文件发现、memory files/resources 同步、package cache 路径和 source revision。打开项目后，双击 workspace 内任意 `.typ` 应能把它切换为当前 main file，并让编译、预览、source mapping、Monaco model 和 diagnostics 都跟随切换。
- Monaco model 的 UTF-16 position/range 与 Tinymist/Typst UTF-8 byte offset 边界有测试覆盖，尤其是中文、emoji、组合字符和跨行 range。
- Completion、hover、signatureHelp、documentHighlight、definition、references、document symbols、selection ranges、rename、formatting、diagnostics、code action、semantic tokens 和 inlay hints 先在 Source/Split 可用；source lens 和 Invisible Parts strip 复用同一 bridge。当前 lens 已开始复用 Monaco/Tinymist 的 completion/hover/signatureHelp/documentHighlight/documentLink/documentColor/colorPresentation/definition/references/documentSymbol/prepareRename/rename/inlayHint/selectionRange/full/delta semantic tokens/rangeFormatting/codeAction edit remap 通道，但不能各自写正则补全、假参数提示、假跳转、假 references、假 diagnostics、假 outline、假 selection ladder、假格式化、假 code action、假语义高亮或假 inlay hints。
- Source editor 获得焦点时遵守普通源码编辑器语义；Document target 的结构 selection、自动 lens 和 placeholder anchor 规则不能反向干扰 Source editor 原生 caret/selection/IME。

当前已有第一版 language-service bridge 纯模型、renderer client/transport 边界、main 侧 Tinymist LSP stdio transport 底座、Electron IPC/preload 边界和 renderer IPC session。bridge 能从 `WorkspaceState` 生成 untitled/project workspace folder、main file URI、memory files/resources，并能从 `SourceEditorDocument` 生成 LSP `didOpen` / `didChange` / `didClose` 通知、completion/hover/signatureHelp/documentHighlight/definition/references/prepareRename/rename position params、documentSymbol/selectionRange/formatting/rangeFormatting/semanticTokens document params、codeAction range params 和 diagnostics range markers。renderer client 只负责把这些通知转发给可替换 transport、把 completion/hover/signatureHelp/documentHighlight/definition/references/documentSymbol/selectionRange/prepareRename/rename/formatting/rangeFormatting/codeAction/semanticTokens 作为 request 发出、把 publishDiagnostics 映射回已同步文档的 source markers；没有 request transport 时必须失败，不能返回假补全、假 hover、假 signature help、假 definition、假 references、假 document symbols、假 selection ranges、假 rename、假格式化、假 code action 或假 semantic tokens。main transport 只负责标准 `Content-Length` JSON-RPC stdio framing、`tinymist lsp` 进程、request/response、server notification、server-to-client request response 和进程退出清理；dev 启动策略先尊重 `TYLINA_TINYMIST_LSP_COMMAND`，再复用已构建 local binary，最后才回退 `cargo run --manifest-path local/tinymist/Cargo.toml -p tinymist-cli -- lsp`，避免真实 smoke 每次被冷编译耗时污染；IPC/preload 只把 request/notification 和 server notification 安全暴露给 renderer。renderer session 现在能通过 preload bridge 发送标准 `initialize` / `initialized`，Source/Split sync 会把当前 active source document 放在首位，同时 open/change workspace 里的其他 `.typ` memory files，并在回到 Document mode 时 close 这一组 workspace documents；收到 `textDocument/publishDiagnostics` 时生成 source markers；initialize 声明 `workspace.configuration`、`textDocument.signatureHelp.dynamicRegistration: false`、`textDocument.documentHighlight.dynamicRegistration: false`、`textDocument.definition.linkSupport`、`textDocument.references.dynamicRegistration: false`、`textDocument.documentSymbol` hierarchical support、`textDocument.selectionRange.dynamicRegistration: false`、`textDocument.rename.prepareSupport`、`textDocument.formatting`、`textDocument.rangeFormatting`、`textDocument.semanticTokens` 的 Tinymist legend/full request，并传入已确认的 Tinymist client `initializationOptions`，main service 会对 Tinymist 的 `workspace/configuration` request 返回同一组 config；Document-only 默认状态不会因此启动 LSP sync。现在还有第一版 opt-in 真实 Tinymist LSP smoke: `pnpm test:lsp-smoke` 已用真实 `local/tinymist/target/debug/tinymist` 跑通 initialize/open main/imported `.typ`/completion/hover/signatureHelp/documentHighlight/definition/references/documentSymbol/selectionRange/rename/formatting/rangeFormatting/codeAction/semanticTokens，并验证真实 `textDocument/publishDiagnostics` 会在语法错误时发布、修复后清空。Monaco Source editor 已有第一版 diagnostics marker/hover 接线、completion/hover/signatureHelp/documentHighlight provider bridge、definition provider bridge、references provider bridge、document symbols provider bridge、selection range provider bridge、rename provider bridge、formatting provider bridge、code action provider bridge 和 semantic tokens provider bridge: markers 会按当前 model URI 过滤，转换为 UTF-16 line/column marker，并写入独立 marker owner；diagnostic hover 会按当前 URI/source offset 合并已发布 diagnostics，LSP hover request 失败时仍保留已有 diagnostic hover；completion/hover/signatureHelp/documentHighlight/definition/references/document symbols/selection ranges/rename/formatting/code action/semantic tokens provider 只对当前 URI 匹配且 session 已 open 的 model 发 request，请求失败时返回空结果，不造假。Source/Split 和 lens 的 code action provider 现在会保留原始 LSP CodeAction，并通过真实 `codeAction/resolve` 合并后续返回的 edit/command；Source lens 还会把 resolved edit 再次局部化回 lens model。Source lens 已有第一版 Monaco/Tinymist surface，lens-local completion/hover/signatureHelp/documentHighlight/documentLink/documentColor/colorPresentation/definition/references/documentSymbol/prepareRename/rename/inlayHint/selectionRange/full/delta semantic tokens/rangeFormatting/codeAction 会映射到完整 draft document 后请求真实 Tinymist，再局部化回 lens model；lens definition/references 第一版只返回同一 draft document 且落在当前 lens 替换范围内的 targets，跨文件或 lens 外 targets 先丢弃；lens documentSymbol 第一版只保留 range 和 selectionRange 都落在 lens 替换范围内的嵌套 symbols，父级在 lens 外但子级在 lens 内时提升子级；lens rename 第一版只保留同一 draft document 且落在 lens 替换范围内的 text edits，跨文件 edit、lens 外 edit、resource rename 和命令执行都丢弃；lens selectionRange 会截断越出当前 lens 替换范围的 parent chain；lens formatting 只请求当前 lens 范围的 `textDocument/rangeFormatting`，不对完整 draft document 做全局 formatting；lens code action 只保留可局部化的 `WorkspaceEdit` text edits，command-only action、外部 URI 和 lens 外 range 会被丢弃，避免不可审计地改写 lens 外 source。SignatureHelp 第一版只按 Tinymist trigger characters 调用真实 `textDocument/signatureHelp` 并映射 signatures/parameters，不代表 lens 内参数提示 UX 完成；DocumentHighlight 第一版只映射 LSP document highlights 到 Monaco highlights，真实 smoke 只验证 Tinymist 当前 loop/break 相关语法高亮，不代表变量引用或全量 symbol occurrence 高亮质量完成；Definition 第一版只映射 LSP `LocationLink` / `Location` 到 Monaco target range，References 第一版只映射 LSP `Location[]` 到 Monaco locations，Document symbols 第一版只映射嵌套 LSP `DocumentSymbol[]` 到 Monaco document symbols，Selection ranges 第一版只映射 LSP `SelectionRange` parent chain 到 Monaco selection range chain，Rename 第一版只映射 `prepareRename` range/placeholder 和 WorkspaceEdit text edits，Formatting 第一版只映射 LSP `TextEdit[]` 到 Monaco formatting edits；这些不代表 workspace outline UI、Document target selection ladder、resource rename、formatter 质量/配置或完整跨 workspace 导航或 rename 质量完成。Code action 第一版只映射 LSP command、`WorkspaceEdit.changes` text edits 和 `codeAction/resolve`，复杂 `documentChanges`、跨文件 edit、resource edit、command 执行安全模型和真实 quick fix 质量仍未完成。semantic tokens 第一版只接 full/delta tokens 和 Tinymist legend，不代表主题配色质量、range tokens 或复杂项目语义高亮验收完成。workspace sidebar/main-file switch 已有第一版 UI/state 切片，但仍未接入真实打开/创建项目、文件树扫描、资源/package lifecycle 或 diagnostics workspace 归属。这些仍只是 Monaco/Tinymist LSP 接线和 workspace UI 的一部分；Document/lens diagnostic UX、Tinymist resources/package cache lifecycle、Monaco UI 质量、workspace outline 体验、Document selection ladder 集成和 source lens/Invisible strip 复用仍待实现。

## Invisible Parts Mode

Document mode 默认只在 visible parts 之间导航和编辑。没有 rendered boxes 的 source range 不参与普通 caret 移动，也不在文档流里伪造幽灵光标。

Invisible Parts Mode 用来临时展开这些不可见源码。Option/Alt 显示所有 invisible parts，但显示形态分层: 页面开头、页面之间和文档末尾直接显示轻量 source code strip；页内 invisible source 显示克制的半透明 affordance、chip 或区域，点击后才打开对应 source lens-like editor。

- Document/page 开头的 prefix code area，用来编辑 `#set`、`#show`、`#let`、`#import` 等前置脚本；即使第一页前没有 invisible prefix，也显示一个空的 prefix source strip，让用户可以随时写入 `set` / `show` / `let` 等前置脚本。
- 页面之间的 page-between code area，用来编辑夹在两页 visible content 之间的 `#pagebreak(...)`、comments、metadata、控制脚本或其它 source gap。
- 文档末尾的 suffix/global code area，用来编辑最后一个 visible range 之后的不可见脚本或全局定义。
- 没有直接 rendered box、但会影响后续内容或被其它 source 引用的定义。
- 页内 `#set text(red)`、局部 `#let x = 1`、局部 `#show` 或 comment 如果能归属到某个 visible block/caret 附近，Option/Alt 展开时显示靠近相关内容的半透明 affordance；点击 affordance 后打开 source lens-like editor，不强行搬到页面之间。

Invisible parts 的位置必须由 provider 基于 source 顺序和 rendered source ranges 判断，不能靠 SVG DOM 或视觉文本猜:

1. provider 收集当前文件中所有可见 rendered source ranges，并按 source order 排序。
2. 两个相邻 visible ranges 之间的 source gap，如果包含没有 rendered boxes 的语法节点，就形成一个 invisible source segment。
3. gap 在第一个 visible range 前，归属为 document/page 开头的 prefix code area；gap 在最后一个 visible range 后，归属为 document suffix/global code area；gap 横跨两个不同 page 的 visible ranges，优先放在这两页之间的 page-between code area。
4. gap 位于同一 page 的两个 visible blocks 之间时，只有能自然显示为 block 间轻量 strip 才使用 strip；否则使用靠近相关 block/caret 的 source lens-like editor，不把页内源码强行放到页面之间。
5. `#pagebreak(...)` 这类会影响分页的 invisible segment，应优先放在对应两页之间的 page-between code area。
6. 相邻 invisible semantic targets 中间只有普通换行或空白时属于同一个 invisible segment，例如连续的 `#set text(red)` 和 `#set heading(...)` 应作为一块编辑；中间出现空行时切分为多个 segment。
7. 无法可靠归属到某个 page/block 的全局定义放在 document prefix 或 global scripts 区域，不能误导成只影响局部内容。

显示规则:

- page/document 开头显示 prefix source code area，承载该 page 或 document 之前 source 区间相关的 invisible scripts。
- page 之间显示 page-between source code area，承载夹在两页 visible content 之间的 invisible scripts。
- 同页 visible blocks 之间如果确实有自然空位，可以显示轻量 block-between strip；否则先用半透明 affordance 靠近相关内容显示，点击后打开页内 source lens-like editor。
- `#pagebreak(...)` 这类页间 invisible segment 使用 page-between source strip，位置在相关两页之间，视觉上类似 prefix code strip，而不是把它伪装成任意一页里的普通文本。
- `#set text(red)`、`#let x = 1`、局部 `#show` 或其它页内 invisible segment 如果能归属到某个 visible block/caret 附近，Option/Alt 展开时显示不遮挡内容的半透明 affordance、chip 或区域；点击后才打开轻量 source lens-like editor。这个 editor 复用 lens 的 live compile、局部错误和 finish 规则。
- source 行号必须显示；不连续行号之间用轻微间隔区分。
- 视觉上是轻量 source strip，不是常驻 IDE 面板。

普通 Document 导航默认跳过 invisible source，不在不可见源码处画假 caret。Left/Right/Up/Down 或 Backspace/Delete 如果从 visible target 的边界遇到 invisible segment，必须先把它变成明确可见的 editing target: 页间 segment 打开对应 page-between strip，页内 segment 打开对应 source lens-like editor。用户进入这些 invisible editing targets 后，方向键在内部移动；到达边界后继续向外移动、点击其它位置或失焦时按 lens finish 规则关闭: 编译成功则确认，编译失败则取消。Backspace/Delete 不允许静默删除 invisible source，必须先让用户看到将要作用的 source-backed range。

快捷键原则:

- Option/Alt 单击保留给 Invisible Parts Mode 显示/隐藏切换。
- Option/Alt 快速双击可以作为 Document / Source / Split 模式切换的 power gesture。
- 如果其它快捷键与 Option/Alt 冲突，应该迁走那些快捷键。当前 selection ladder 扩选键盘入口已迁到 Primary+Shift+ArrowUp（macOS 为 `Cmd+Shift+ArrowUp`，其它平台通常为 `Ctrl+Shift+ArrowUp`），缩选键盘入口为 Primary+Shift+ArrowDown（macOS 为 `Cmd+Shift+ArrowDown`，其它平台通常为 `Ctrl+Shift+ArrowDown`），不占用 Option/Alt；后续仍要补可发现入口和可配置组合。
- 必须有可点击 UI 入口；Option/Alt 不能是唯一发现方式。
- Option/Alt 展开时应一次性显示当前视图相关的所有 invisible parts: 不属于正文可见内容的 document/page prefix source strip、page-between source strip、document suffix/global scripts 直接显示为 code area；页内局部 invisible source 显示半透明 affordance、chip 或区域，点击后进入对应 source lens-like editor。关闭时回到只显示 visible targets 的 Document surface。

Invisible source strip 也是 editing surface。它应复用 source editor/LSP bridge，支持 completion、hover、diagnostics、selection/caret 同步和 source patch history。聚焦 invisible strip 时，可以轻量高亮它影响或关联的 rendered range；但普通点击 visible text 仍默认编辑 visible text，不默认跳到 invisible rule。

## `set` / `show` rule 策略

`set` 和 `show` rule 是 Document mode 最容易误导用户的地方，因为它们影响的是渲染语义，不一定对应当前可见文字。

原则:

- 直接编辑可见文字时，默认编辑内容本身，不默认改上游 rule。
- 当用户明确选中 rule source range，或通过专门的 style/lens 入口进入时，才编辑 rule。
- 改 rule 的 UI 必须显示影响范围或至少说明它是规则编辑，不是局部文本编辑。
- `show` rule 可以把可见文本替换成完全不同的内容；这类输出不能假设可见文字等于 source。
- 若 provider 不能证明当前可见内容和 source range 的关系，不能伪造映射；只有 provider 明确给出 coarse target 时才显示粗 selection、lens 或 Source/Split 显式源码编辑面。

### `set` rule

`set` rule 常用于字体、字号、标题编号、列表 marker、页面等样式。它会影响后续内容或当前 block 内内容。

Document mode 的第一阶段不做常驻 inspector。可接受路径是:

- 用户选中规则本身或其可定位 source range: 打开 source lens 编辑。
- 用户选中受影响内容并尝试改样式: 后续可以给 style popover，但必须生成明确 source patch，并展示影响范围。
- 若影响范围无法确定: 引导到 Source/Split。

### `show` rule

`show` rule 可以是 show-set，也可以是 transformational show rule。它会重写 heading、raw、math、link、regex 文本或整个文档。

Document mode 的第一阶段策略:

- 可见文本的普通输入仍优先编辑原始内容 source range。
- 点击 `show` rule 生成的装饰、替换文本、自动编号或模板外壳时，provider 应优先返回可解释的结构 range。
- 复杂 transformational show rule 不进入直接 WYSIWYG 编辑；优先 source lens 或 Source/Split 显式源码编辑面。
- 对 `show: rest => ...` 这类全局模板，不做局部假编辑；需要明确进入模板/rule 编辑路径。

## Provider 能力要求

本文档不固定具体协议字段，但后续 provider 必须朝这些能力收敛:

- page point -> source range / structure range。
- source offset -> rendered caret positions。
- source range -> rendered selection boxes。
- selection ladder candidates。
- preview anchor mapping: 给定 source offset 和 anchor kind，返回真实 caret position。
- source context: 当前 offset 的语法模式、附近结构、是否处于 heading/list/math/block、所属文件。
- source edit range context: 当前 active edit range 的语义类型、可直接编辑性、推荐 editing surface。
- text-inside-container context: 能区分 theorem/showybox/Touying body 内的可直接编辑文本、容器 body range 和完整容器调用 range。
- LSP bridge 或 Tinymist language service 查询: completion、hover、diagnostics、semantic tokens 的最小路径。
- style/rule context: 当前 range 是否由 `set`/`show` rule 影响，相关 rule source range 是否可定位。
- workspace memory files/resources/packages 的长期 session 更新。

所有能力必须查询当前成功编译视图或 preview draft 视图。不能每次 spawn 进程、冷启动 compiler、重新构建完整 workspace 后再把耗时解释成实时体验。

## 状态流

Document edit 的标准流:

```text
user event in Document
  -> page point / current Document selection
  -> provider resolves source range or document intent
  -> state creates source patch draft or preview anchor draft
  -> long-lived Typst/Tinymist session compiles
  -> success: update SVG, remap caret/selection, optionally promote history
  -> failure: keep last success preview, keep local draft, show local error
```

自动 lens edit 的标准流:

```text
Document caret + user input/context
  -> provider resolves source context and anchor
  -> open inline lens without manual button
  -> lens owns caret and creates preview patch only
  -> success updates preview without committing history
  -> rendered preview click/caret mapping stays tied to lens draft
  -> Enter commits as one source patch transaction
  -> Escape cancels and restores original preview/caret
```

选区 lens edit 的标准流:

```text
current Document selection
  -> open source lens with selected source text
  -> lens owns caret
  -> edit creates preview patch only
  -> success updates preview without committing history
  -> commit promotes source patch into history
  -> cancel restores original preview and selection
```

Preview anchor 的标准流:

```text
collapsed Document selection has no rendered caret
  -> choose anchor kind from source context
  -> build preview-only source with anchor and offset map
  -> compile preview draft in long-lived session
  -> resolve anchor rendered position
  -> draw caret at real Typst layout position
  -> next user input writes canonical source at original offset
```

## 当前实现缺口

下面这些不能再被已完成项掩盖:

- 空标题、空列表、空行 caret 仍需要 preview-only placeholder/anchor 正式机制；旧 collapsed-caret 自动结构 fallback、renderer 旧 bridge 坐标复用和 provider 空行/空 marker 相邻坐标 fallback 都已删除，不能再用 heuristic fallback 掩盖这个缺口。
- Enter 和连续 Enter 需要 document-level 可见编辑位，不能只检查 source 里有换行。
- `=`、`-`、`+` 需要结构化输入规则和自动空格。
- `$`、`#` 和 `@` 已有第一版自动 source lens trigger: 在 Document text caret 输入 `$` 会打开 lens-local draft `$$`，输入 `#` 会打开 lens-local draft `#`，输入 `@` 会打开 lens-local draft `@`；三者都不先污染 committed source。`#` / `@` 初始 draft 可能编译失败，这种错误必须局部显示在 lens 内，不能变成全局错误或提交到 source。可附着 `<label>` 已有第一版 collapsed caret provider 切片: heading 尾部输入 `<` 会先通过 Tinymist-backed `labelAttachTargetForSourceOffset` 判断是否存在可附着 visible structure target，命中后打开 lens-local label draft，source replacement 为对象后分隔空格加 `<...>`；真实 Typst/CDP 已确认空 label `<>` 会渲染成可见文本，因此当前第一版使用 ` <_>` 并选中 `_` 作为 placeholder label。plain paragraph 尾部返回空时才按普通文本输入 `<`。但这还不是最终 lens UI，也还没有完成 rendered math/code/reference/label caret 双向同步、Escape/blur 全路径、中文/数学混排、block math、Tinymist reference/citation completion、长 code/script、figure/display math/theorem/package 输出和真实窗口 `<label>` 全矩阵。
- 带 trailing label 的对象 range 需要整体识别，例如 `$ x + y $ <math>` 不能只把 `$ x + y $` 当成完整结构。
- 首次真实编译/provider ready 前的 loading/progress 已有第一版 first render pending / failed 状态；后续还要细化 provider initializing、资源/字体/包加载和打开项目进度，继续禁止用 scaffold 或假占位文档冒充首屏预览。
- 点击或方向键移动到数学、CeTZ/Fletcher、figure、包输出等结构对象时，应显示 selection 而不是假 caret；Enter-to-edit selection 已有第一版路由，但最终 lens UI、结构对象全路径、Split/Source active range 高亮和真实窗口验收仍未完成。
- Theorion/showybox/Touying body 内普通文本需要优先 direct edit；不能因为外层是包输出或样式容器就默认整块 selection。
- Editing surface 已有第一版状态，能区分 Document、Source 和 Split 右侧 Document input bridge 的输入归属；但 active edit range 仍未完全统一到同一套状态，SourcePane、Document selection 和 source lens 仍容易各自维护范围。
- Split/Source 左侧已经进入第一版 Monaco source editor surface，不再是长期 textarea scaffold；第一版 LSP diagnostics markers/hover、completion/hover/signatureHelp/documentHighlight/definition/references/documentSymbol/selectionRange/rename/formatting/codeAction provider bridge 和 semantic tokens provider bridge 已能进入 Monaco，但它还没有完整真实 Tinymist completion/hover/signatureHelp/documentHighlight/definition/references/documentSymbol/selectionRange/rename/formatting/codeAction 质量验收、Document/lens diagnostic UX、formatter 配置/触发时机、语义高亮主题质量、失焦 mirror 视觉等价或真实工作区侧栏。
- Workspace 内部 source range 是 Document/Split 同步的可编辑边界: 右侧 Document 点击或 provider 返回 workspace 内 imported/include `.typ` range 时，左侧 Source 可以跳到对应文件并显示 caret/selection，但 main file 不因此改变；文件树单击 `.typ` 只打开 Source 文件，双击才 pin/switch main file。package cache、系统库、工作区外文件或单文件 recent 之外的 source range 不进入可编辑 Document caret/selection/lens，也不能生成 source patch；后续只能显示只读或不可编辑反馈。
- Lens 定位、尺寸、拖动和不遮挡 active edit range 还没有完整验证。
- 真实平台 IME 还没有完成: 当前已有 `compositionend.data`、input bridge value / `InputEvent.data` 提交路径，以及 CDP 可验证的 preedit draft compile 路径，但还不能据此宣称系统中文输入法全路径可用；候选窗必须跟随 provider-backed caret，首个拼音字母不能通过 keydown 污染 source，真实 preedit 下划线/候选窗、确认/取消、回车/空格选词和 Backspace 改候选仍要实测。
- Document-only 上下左右还只是 source line/column 移动，不是最终视觉行/文档结构导航。
- Document drag selection 已有第一版同页同文件文本范围和 pointermove 实时 provider-backed 高亮反馈；跨页/跨文件、拖动自动滚动和结构对象拖选仍未完成。
- 双击文本选词已有第一版，只覆盖 identifier-like run 和连续 CJK run；中文词典分词、结构对象双击和三击 selection 未完成。
- Primary+Left/Right 和 Shift+Primary+Left/Right 已有第一版 source-local semantic boundary 移动/扩选，覆盖英文、连续 CJK、identifier-like token、中文标点和空白跳过；它还不是完整 Tinymist/Typst source context，也不是中文词典分词。
- Shift+Left/Right、source line/column 版 Shift+Up/Down 和 Shift+Click 已有第一版 source-backed 文本扩选；真正视觉行 Shift+Up/Down、跨页/跨文件 Shift+Click 和结构对象 Shift+Click 未完成。
- Split selection 已有第一版双向实时同步: 右侧 Document selection 会同步到左侧 Source editor 的 selection/caret，左侧 Source selection 会刷新右侧 Document selection boxes；后续仍要补完整 source editor decoration、LSP 高亮、跨页/跨文件、结构对象和拖动自动滚动。
- selection ladder 已有第一版键盘缩选，但仍需要鼠标/菜单等可发现入口；缩选必须回到 provider-backed ladder 历史里的上一层，不从 SVG/DOM 或源码文本猜测更小范围。
- Source lens 已有选区按钮/live draft、第一版 Monaco lens surface、第一版 `$` inline trigger、第一版 `#` code/script trigger、第一版 `@` reference trigger、第一版 selection Enter 路由、第一版 Tinymist definition/references/documentSymbol/prepareRename/rename/selectionRange/rangeFormatting 局部化和第一版 codeAction edit 局部化；但最终 UI 仍未完成: 需要继续打磨简洁克制的单行/多行自适应 lens、圆形 check/x icons、rendered preview 双向同步、拖动避让和 Enter/Escape/blur finish 全路径。
- 第三方包和复杂 lens 体验需要按本文档重新研究。当前 CeTZ/Fletcher/cetz-plot/Lilaq/Theorion/showybox/Touying 的小 fixture 和 source lens 切片只证明部分 mapping/lens 方向成立，不能继承旧 checkbox 视为 Level 3 或完整 UX 完成；后续必须逐类验证普通文本 direct edit、结构 selection、selection ladder、lens/显式源码编辑面、commit/undo 和错误恢复。
- `set`/`show` rule 还没有清楚的 Document mode 编辑入口和影响范围反馈。
- Raw/code block surface 还没有设计完成: inline raw 可直接编辑，但块级代码、语言 tag、show-rule/package 装饰、Mermaid/mmdr 图形输出如何定位和编辑仍缺真实 fixture。
- 富剪贴板未完成。
- 多文件 UI 和跨文件 Document selection/lens 真实窗口路径未完成。

## 验收标准

每个相关功能完成时至少需要以下证据。

### Rust/provider

- 空段落、连续空段落、空标题、空列表、空枚举的 preview anchor mapping 测试。
- 中英文混排 offset 测试，覆盖中文前后英文。
- show rule 改写文本后，不从 visible text 反推 source。
- raw/code block provider 测试覆盖 inline raw、普通 fenced block、带语言 tag 的 block、Codly/Zebraw 装饰输出和 `show raw.where(block: true, lang: "mermaid")` / mmdr 渲染输出。
- set rule 改字号后，caret height 来自真实渲染。
- source range -> rendered selection boxes 覆盖跨行、跨页、粗结构和 package 输出。
- selection ladder 覆盖文本、标题、列表、数学、figure、theorem、CeTZ/Fletcher/Touying 小样例。
- source context 能识别 caret 附近是否处于或正在创建 inline math 等 lens 触发范围。
- lens draft 中的 source cursor/range 可以映射到 rendered preview，rendered preview 点击可以回到 lens draft source offset 或最小可解释 range。

### Renderer state

- Document selection 是一等状态，caret、text range、structure range、provider coarse range 和 lens 都能表达。
- Active edit range 是一等状态，Document selection、Source/Split 高亮、lens draft、copy/delete/undo 共享同一范围。
- Editing surface 是一等状态，能区分 Document direct edit、Document lens、Split source editor 和 Invisible Parts/code-area source editor；Source-only 不再作为用户可切换产品模式。
- 输入、删除、paste、Enter、结构 marker、IME、undo/redo 都走同一套 draft/promote/history 边界。
- Document mode 输入 `$` 能自动进入 inline math lens 状态，不污染 committed source。
- Inline lens 的 Enter 确认和 Escape 取消都形成清楚的状态转移。
- Lens draft 不推进 committed history。
- Provider unavailable 时不启用假编辑。
- First render pending 时显示真实加载/进度状态，不显示假 document placeholder，也不启用 Document 编辑。
- Pending compile 时不显示旧 caret 坐标。
- Source editor surface 能接收 active edit range，同步 selection/caret，并保留 LSP 查询所需的 file path/source offset。
- Source editor / LSP 使用真实文件路径；Tylina Draft 在 app data 下实时保存为真实 `.typ` 文件后再交给 Tinymist，`/untitled` 或 `/drafts` 这类虚拟路径不能作为产品 LSP/编译路径。

### 真实窗口或等价截图

- 真实交互验证必须先确认命中了真实可映射内容: CDP/Playwright 脚本点击 Document 文本时，应从真实 SVG glyph/group/line bbox 或 provider 可命中区域计算坐标；不能用页面百分比、页边距猜测或空白点击的结果判断功能成败。
- Document-only 空标题 caret 可见且为标题大小。
- 首次真实编译完成前显示 loading/progress/skeleton 状态，不显示假文档、假 caret 或可点击的假 source range；首次编译失败显示错误空状态或修正入口。
- Document-only 空列表 caret 可见且在列表正文列。
- Document-only strong/emph/raw text run 可直接输入、继续编辑和退出；点击已有加粗/斜体/raw 内容后 caret 继承对应 typing attribute，不打开 lens。
- Document-only 中文输入法可以真实输入中文，候选窗跟随当前 provider-backed caret，首个拼音字母不会通过 keydown 污染 source；composition preedit 会进入 rollback-only Typst draft 并真实渲染，确认后用最终中文替换 preedit，取消后恢复原 source；composition start/update/preedit、候选确认/取消、回车/空格选词和 Backspace 改候选不会丢字、乱提交或跳光标。
- Document-only 普通 fenced code block 可在原位编辑代码正文，语言 tag 用轻量浮动编辑框修改；行号、语言 tab、边框、背景和高亮装饰不当作可编辑正文。
- Codly/Zebraw 这类 raw block 装饰包如果能保留 raw line/column mapping，应能点击 rendered code 文本并原位编辑；不能稳定映射时显示 raw block selection 并用 Enter 打开 code block lens/Source。
- Mermaid/mmdr 这类把 raw block 渲染成图的路径不显示假文本 caret；点击图显示 raw block selection，Enter 打开 Mermaid source lens/code block editor，实时预览仍走真实 Typst 编译。
- `_` 和 `-` 在 identifier/word 内不会误触发 emph 或列表；`snake_case`、`foo_bar`、`kebab-case` 等按普通文本/identifier 处理。
- `\#`, `\$`, `\*`, `\_`, `\@` 等 escape 不触发对应 lens 或 marker；Backspace 按用户感知删除字面字符。
- `@` reference、`<label>` label 和 comment 输入有轻量语义入口；普通 `<` 默认字面输入；不可见 comment/label 能通过 Invisible Parts Mode 或 chip/lens 找回并编辑。
- `$ x + y $ <math>` 这类带 label 的公式在 Document selection、Source/Split 高亮、copy/delete 和结构 lens 中按公式加 label 的整体 source-backed object 处理。
- 连续 Enter 后每个编辑位都可达，caret 不消失。
- 中文、英文、中英混排 caret 水平和竖直位置正常。
- 点击或方向键移动到 inline math、display math、CeTZ/Fletcher/package block 时显示 selection 高亮，不显示假 caret。
- 非折叠 selection 状态下裸 Enter 打开 selection lens；Split 模式下同样的 selection 也会定位并浅高亮 source editor range，但右侧 Document surface 的 Enter 不能回退为换行替换选区。
- Document-only 输入 `$` 后自动出现单行 inline math lens，lens 贴近 caret，实时渲染结果不遮挡正文。
- Inline math lens 显示一行 source 输入，例如 `$x + y$`；lens 不遮挡下方公式，source caret/selection 与 rendered formula caret/selection 双向同步。
- Fletcher/CeTZ 等多行 lens 刚好显示需要的行数，超过最大行数才滚动，且默认不遮挡当前 rendered block。
- Lens 被临时拖动后仍保持 source/rendered 双向同步，且拖动不进入 source/history。
- Theorion/showybox/Touying body 内可定位普通文本单击后显示 text caret 并可直接编辑；双击、selection ladder 或非 Option 的扩选快捷键才扩大到 body/container selection。
- Source/Split 或 lens 内有基础源码高亮、completion、hover/signature help/document highlight/document links/document colors/diagnostics/definition/references/inlay hints/selection range/formatting/code action 的最小可验证路径；Source/Split 已有第一版 diagnostics markers/hover、completion/hover/signatureHelp/documentHighlight/documentLink/documentColor/colorPresentation/definition/references/documentSymbol/selectionRange/rename/formatting/codeAction/inlayHint provider/resolve bridge 和 semantic tokens provider bridge；lens 已有第一版 Monaco surface、completion/hover/signature help/documentHighlight/documentLink/documentColor/colorPresentation、definition/references/documentSymbol/rename/selectionRange/rangeFormatting/codeAction edit/resolve 局部化、局部 diagnostics、full/delta semantic tokens remap 和 inlay hint/resolve remap，但真实 Tinymist response 质量、Document/lens diagnostic UX、Tinymist 侧 range semantic tokens 支持、code action command 执行安全模型、跨文件 navigation/rename UX、resource rename、resource edit、inlay refresh、颜色 picker 真实 UX、formatter 配置/触发时机和语义高亮主题质量仍待实现；没有错误时不显示常驻 diagnostics 面板。
- Inline math lens 中输入中文周围文本和英文数学符号时，preview、caret 和提交后的 Document caret 都可见且位置正确。
- Inline math lens Enter 提交、Escape 取消都有真实窗口验证。
- 鼠标拖选 rendered 文本、双击/三击 selection、Shift+Arrow 和 Shift+Click 扩选都有可见 provider-backed range；不能用 Source/Split textarea selection 同步冒充 Document selection。
- Source lens 不遮挡选区，不出现双光标。
- show/set rule 相关 lens/code area 不误导用户。
- 编译失败保留成功预览，并把错误显示在当前编辑入口附近。

### Lens UI

最终 source lens 必须像贴近内容的小编辑器，而不是 IDE 面板。

- Inline lens 默认单行，宽度随内容和附近空间自适应；只有超过最大宽度或可用空间时才折行。
- 多行 lens 按内容行数自适应高度，超过最大行数才显示内部滚动。
- Lens 默认出现在 active edit range 上方或最近不遮挡的位置，空间不足时翻转；可临时拖动避让内容，拖动不进入 source/history。
- Lens 旁只保留两个小圆形浮动 icon: check 确认、x 取消；不要标题栏、说明文字、重 toolbar、属性面板或大 modal。
- Lens 内部是正常 source editor surface: ArrowLeft/Right/Up/Down、Shift+Arrow、Primary/Option+Arrow 等必须先交给 Monaco/Tinymist editor 处理 caret、selection、word/line movement 和 suggest widget；只有裸方向键在 Monaco 处理后 selection 没有变化且仍处于真实边界时，才按该方向离开 lens 并回到 Document target resolution。不能在 keydown 阶段用 `preventDefault` 抢走正常编辑。
- Enter/check 只有在最新 draft 真实编译成功时确认；Escape/x 取消并恢复打开前 source、preview、selection/caret 和 history。
- Focus 离开或点击其它位置时，如果最新 draft 成功就确认，失败就取消；不能用旧成功 preview 提交当前 pending/failed draft。

## 实施顺序建议

1. 先写失败测试固定当前缺口: 空标题、空列表、连续 Enter、`$` / `#` / `@` 自动 trigger lens、`<label>` chip/lens、带 label 公式 range、Document drag selection、Shift 扩选。
2. 引入 preview anchor 状态和 provider 查询，替换空结构 heuristic fallback。
3. 把 Document target、active edit range、editing surface 重构为一等状态，区分 caret/text range/structure/provider coarse range/lens/Source-Split editing surface。
4. 实现点击和方向键在 text caret 与结构 selection 之间移动；结构 selection 按 Enter 进入 editing surface。
5. 实现 document-level `=`、`-`、`+`、`/`、Enter 规则，并用这些纵向切片反查 preview anchor/caret 是否可靠。
6. 实现 `*` / `_` / inline raw text run、identifier-safe marker 判定、escape 抑制 marker 和 Backspace/方向键跨 run 行为。
7. 实现 `$` / `#` / `@` 触发的自动 trigger lens，先打通单行 lens、实时预览、Enter/Escape、提交后 caret remap。
8. 实现 raw/code block surface 的最小纵向切片: 普通 fenced block 原位编辑、语言 tag 浮动编辑框、Codly/Zebraw 装饰映射、Mermaid/mmdr rendered diagram 的 selection -> source lens。
9. 实现 label chip/lens、普通 `<` 字面输入消歧、带 trailing label 对象 range 和 comment invisible strip 的最小纵向切片。
10. 把 Source/Split 从 textarea scaffold 推进到可承接 active edit range 的 source editor surface，并验证浅高亮和 selection/caret 同步。
11. 接入 Tinymist language service 的最小 LSP 能力: diagnostics markers/hover、completion/hover/signatureHelp/documentHighlight/definition/references/documentSymbol/selectionRange/rename/formatting/codeAction provider bridge 和 semantic tokens provider bridge 已有第一版，继续补真实 Tinymist completion/hover/signatureHelp/documentHighlight/definition/references/documentSymbol/selectionRange/rename/formatting/codeAction 质量验收、Document/lens diagnostic UX、formatter 配置/触发时机和语义高亮主题质量，先覆盖 Source/Split，再让 lens 复用同一能力。
12. 补 Document drag、double click、Shift 扩选、selection ladder 可发现入口，并继续复查缩选在复杂结构里的 provider-backed ladder 历史。
13. 扩展选区 source lens 的小范围和中等块体验。
14. 为 `set`/`show` rule 增加明确的 rule lens/code area 策略和最小 fixture。
15. 每一步都做真实渲染截图，不只跑单元测试。

这些步骤不是瀑布。若 inline math lens 或列表/标题输入暴露 provider、anchor、draft/history 的前置问题，应回头修正前置能力，而不是把后续体验硬压到 Source/Split。

## 反例

以下实现方向应被拒绝:

- 把 caret 消失解释成“source 已经更新，等用户切 Source 看”。
- 对空标题或空列表继续用相邻同类行推断长期位置。
- 让 Document mode 输入 `=` 后只是 source 多了一个字符，但页面没有标题大小 caret。
- 让 Document mode 输入 `$` / `#` / `@` 后只是 source 多了一个字符，页面没有自动 lens、没有局部错误、没有可取消草稿。
- 点击数学公式、CeTZ 块或 package 输出时硬画一个猜出来的细 caret。
- Split 中已经有 source editor surface 时还要求用户点击额外 lens 按钮才能编辑 active edit range。
- Lens、SourcePane、Document selection 分别维护不同 range，导致高亮、源码选区和 undo 事务互相不同步。
- 只支持 Source/Split 选区，然后宣称 Document selection 完成。
- 只支持选中后点击 `{}` 的 lens，然后宣称 inline math 或上下文 lens 完成。
- lens 打开时仍显示闪烁 Document caret。
- 点击 show rule 生成的可见文本后，直接按 visible text 替换 source。
- 点击 Mermaid/mmdr 渲染出的图形后，在图上硬画 code caret，或者只截取 SVG 文本而丢掉原 raw block source。
- 把 Codly/Zebraw 的行号、语言 tab、highlight 装饰当作 raw code 正文编辑。
- 为每个第三方包写一套基础编辑器，绕过通用 source/doc mapping。
- 把复杂结构强塞进巨大 overlay，遮挡文档且没有清楚的显式源码编辑面。

## 本文档自查

- 范围自查: 本文档只定义光标、占位锚点、Document-level 输入、selection、lens、`set`/`show` rule 的原则和验收，不提前写未验证的具体协议字段或 anchor 表达式。
- 方向自查: 所有交互都保持 source canonical，不引入第二份富文本模型；所有视觉反馈都要求来自真实 Typst/Tinymist mapping 或 preview anchor 编译结果。
- 当前状态自查: 文档明确承认当前 selection 和空结构 caret 仍未完成，没有把最近 heuristic fallback 写成正式完成。
- UX 自查: 每个基础动作都要求 Document-only 可见反馈，Source/Split 是复杂情况的显式源码编辑面，不是普通编辑的默认答案。
