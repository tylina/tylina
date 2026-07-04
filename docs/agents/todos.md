# Tylina Todos

这是当前执行队列和阶段任务地图。`roadmap.md` 解释为什么做；这里记录要做什么、先后顺序和完成标准。Phase 0 ~ Phase 6 是高度相关的基础能力轨道，尽量同步推进，不按瀑布打卡；但同步不是乱并行，仍按自然依赖和当前风险收敛。开新 goal 时，优先从“当前第一优先级”取任务；不要跳到后面做纯视觉 UI，除非前置 provider 能力已经成立。当前 `$` / `#` / `@` trigger lens、selection lens live draft、局部错误和 commit/cancel 已有第一版真实路径，因此通用 lens UI 的克制化、美化和边界交互可以作为近期优先纵向切片推进，但不能脱离真实 draft/compile/source mapping。当前最紧急问题是 Document 光标、selection 和空结构/空白目标: 旧 fake caret / heuristic fallback 必须删除，空结构必须走真实 Typst 可编译的 preview-only placeholder/anchor。

## 执行纪律

- [ ] 默认使用 `pnpm`，不要引入 yarn lockfile 或 npm lockfile。
- [ ] 默认只修改当前独立 `tylina` repo。
- [ ] 不要回头改 `typst.ts/packages/**`，除非当前仓库已经有清楚复现、失败测试和用户确认。
- [ ] 真实编辑能力必须走 Typst/Tinymist-aware provider。
- [ ] 不允许用 SVG `textContent`、可见文本、DOM 顺序、DOM text index 或重复文本匹配源码。
- [ ] SVG `data-span`、debug span、renderer path 只能作为调研对象；没有真实语义验证前不能当完成标准。
- [ ] 没有真实 click-to-source 前，不要宣称普通文本 caret/input 完成。
- [ ] 测试 provider 只能测 UI contract，不能冒充真实 provider。
- [ ] 行为功能先写失败测试，再实现。
- [ ] 旧代码或旧测试如果只是在保护旧设计、scaffold 行为、heuristic fallback 或已经被 docs/agents 否定的体验，应直接删除或改成最新设计的验收；不要为了兼容旧测试而绕开正确路线。
- [ ] 旧实现如果只是在掩盖真实输入、映射、selection 或渲染问题，应删掉或重构；不能用阻止默认事件、特殊键绕行、假 provider、静态断言等取巧修复替代根因分析。
- [ ] Tylina 代码组织必须保持清楚边界: provider/source mapping、editor state、Document target/active edit range/editing surface、renderer UI、sidecar/IPC、source editor/LSP bridge 各自有明确职责；如果 App、editor-state 或测试文件继续膨胀到上千行、为了兼容旧 scaffold 堆条件，优先按边界拆模块和测试文件，而不是继续在大文件里追加逻辑。
- [ ] 涉及 UX 的功能必须真实渲染查看，不能只跑单元测试。
- [ ] 真实窗口/CDP/Playwright 验证必须先证明点击点命中了真实可映射内容: 文本点击要根据 SVG glyph/group/line bbox 或 provider 命中区域选点，不能用页面百分比或空白点击结果判断 caret/lens/selection 是否失败。
- [ ] Phase 是能力轨道，不是瀑布，也不是强行并行；按自然依赖顺序推进。
- [ ] 对强相关能力，可以用后续用户功能的最小纵向切片反向暴露前置问题。
- [ ] 后续功能在 scaffold/test provider 下可以作为 UX/prototype 验证，但不能冒充真实完成。
- [ ] 初始加载、provider 启动、打开项目、加载资源/字体/包和首次真实编译期间，必须显示明确 loading/progress/skeleton；不能用假文档、假正文或 scaffold preview 冒充可编辑预览。
- [ ] 完成前运行相关 `pnpm typecheck`、`pnpm build`、测试命令。
- [ ] 计划和实现发生偏差时，同步更新 `docs/agents`，但不要写未确认的协议细节。
- [ ] checkbox 只能表示对应验收项本身完成；如果只是一个后端 fixture、一个 package literal、一次 CDP 纵向切片或一条截图证据，应写成“已验证证据”，不能把复杂 UX、Level 3 包体验或完整 lens 机制勾成完成。
- [ ] 遇到性能、编译、渲染、source mapping、编辑模型这类架构问题时，先调研参考实现和当前数据生命周期，再写计划和测试；不能先做局部 shortcut。
- [ ] 编译性能的正确方向是长生命周期 compiler/session、memory file 更新、增量计算和复用当前成功 artifact；一次性 CLI、每次 spawn、直接运行已构建二进制只能算诊断或临时 spike，不能算实时/增量编译完成。
- [ ] 每个实现方案都要能回答“它是否让最终 Typora-like Typst 编辑器更真实”，否则宁可停下来重查 Tinymist、typst.ts 或旧文档，不要用容易通过测试的替代方案糊过去。

## 当前第一优先级

- [ ] 删除 Document caret/selection 的 fake fallback 行为: 不再把 provider 无法给出 text caret 的 collapsed source offset 画成猜测 caret，也不再用相邻行、空白 range、DOM/SVG 文本、debug span 或“隐藏 overlay”掩盖 mapping 缺失；找不到真实 text caret 就进入 DocumentTarget selection、invisible strip/lens 或 placeholder anchor 路径。注意 `#rect()`、figure、display math、shape 等可见结构对象的 provider-backed structure selection 是目标行为，不是 fake fallback；要删除的是 `= `、`- `、`+ `、空段落和空白 target 这类缺真实 span 时猜 caret 的 fallback。
- [ ] 保持 Document-only 与 Split 右侧 Document surface 行为一致: Split 只是多显示左侧 source editor；右侧 Document 的普通输入、IME、方向键、selection、Enter/Shift+Enter/Cmd+Enter、Backspace/Delete、paste、marker/placeholder、structure selection、lens 和 invisible parts 不能分叉成另一套逻辑。测试和真实窗口验收应同时覆盖 Document-only 和 Split 右侧 Document surface。
- [x] 删除 collapsed caret 无 text rendered position 时自动转 structure selection 的旧 fallback: renderer 不再对 element/空 caret positions 请求 selection ladder，也不再把缺失 text caret 自动改成 structure selection boxes；结构选择必须来自显式 hit、结构边界 probe 或后续 DocumentTarget。
- [ ] 修复“输入/选中一个空格后右侧 Document 自动显示空格 selection 并卡住”的问题: 单个空格、纯空白 range、marker prefix range 不能生成可见 structure selection，也不能让方向键陷入无效状态；Source/Split 可以自由选空白，但 Document 只能在有效 visible target、invisible part editor 或 placeholder anchor 间移动。
- [ ] 修复 Document mode 编辑后视口跳到顶部的问题: 普通输入、IME preedit/commit、Enter、Backspace/Delete、paste、source lens commit/cancel 和重编译 remap 都必须保持当前编辑位置可见，不能因为重新渲染 SVG、selection/caret remap、Source/Split scroll sync 或 focus return 把 Document scrollTop 重置到 0。
- [x] 接入第一版 Document input bridge 防滚动锚定: Document surface 和 input bridge 聚焦都使用 `preventScroll`，provider remap 暂时清空 caret positions 时 input bridge 保留上一版 provider-backed caret placement，避免编辑/重编译期间回到页顶或左上角。
- [ ] 实现 preview-only 有效字符 placeholder/anchor 机制: 空标题、空列表/枚举/术语项、连续空段落、marker 后空内容、空 style/raw run 和连续 Enter 都必须通过可编译的 draft/mapping anchor 产生真实 span/bounds，从而定位 caret 高度和位置；anchor 不写入 canonical source、history 或用户可见 Source/Split 文本，用户输入后替换/清理。
- [ ] 用不可见字符占位锚点重做 `=`, `-`, `+`, `/` 等空结构输入和 Backspace/Delete/方向键验收: marker 自动补空格后必须有准确 caret；空结构退化、继续输入、换行续写、删除 marker 和 IME/composition 都不能依赖旧 fallback。占位锚点必须是 Typst 能生成真实 text span/bounds 的非普通空白字符；不能用普通 ASCII space、`zws`、可见符号、`hide` wrapper 或 DOM/fallback 猜测冒充。
- [x] 接入第一版 `=`, `-`, `+` 空结构 NBSP preview-only anchor: Document 输入 marker 后，canonical `state.source` 和 Source/Split source editor 只包含真实 `= ` / `- ` / `+ `，compile workspace 临时插入不可见 NBSP 字符用于真实 Typst caret mapping；成功预览后仍保持 anchor preview pending，继续输入正文会替换为普通 document draft。Rust/Tinymist mapping 已验证 NBSP 能返回有高度的 text caret；这还没有覆盖 `/` 术语、连续空段落、Backspace/Delete 退化、IME、真实窗口截图和完整方向键矩阵。
- [ ] 在空结构 placeholder 和 Document target/方向键稳定后，推进 `*` strong、`_` emph 和 inline raw 的直接 Document 写作语义: 它们默认不开 lens；输入 marker 后能形成可继续输入的样式 run，点击已有样式文本后 caret 继承 typing attribute，再次输入对应 marker 或合适的退出动作结束样式；Backspace/Delete 清空内容后应同步删除成对 marker，不污染 source，也不能让 caret 消失。
- [ ] 修复 Document 方向键结构 selection 矩阵: Left/Right/Up/Down 都要在 provider-backed DocumentTarget 模型里工作；从 text caret 移到 `#rect()`、display math、figure/table/raw 等非文本 visible structure 时选中完整结构，继续移动必须从 selection 边界继续走，而不是从旧 caret 或结构内部错误 offset 继续；当前不能只有 Left 触发结构 boundary probe。
- [ ] 修复带 trailing label 的块级结构 selection range: `#figure(... ) <fig:rect>`、display math `$ ... $ <math>`、table/figure/raw/code block 等带 label 的可见结构必须把 trailing label 纳入同一个完整 selection unit，不能只选函数调用或主体。
- [ ] 找时机重构超过千行的核心文件: `App.tsx`、`editor-state.ts`、大测试文件应按 provider adapter、Document target/navigation、input bridge/IME、source editor surface、source lens、renderer overlay 和 fixture/test helpers 拆分；重构时同步删除保护旧设计的测试和不符合文档预期的代码。
- [ ] 继续推进左侧 Source editor 架构，不要停在“换成 Monaco UI”这一步: Source/Split 左侧已经有第一版 Monaco surface、diagnostics markers、completion/hover/definition/references/documentSymbol/codeAction/semanticTokens provider bridge、workspace sidebar UI 和 `.typ` main-file switch 状态切片，但真实 Tinymist workspace language feature 质量、diagnostic hover、语义高亮主题质量、真实打开/创建 workspace、资源/package lifecycle 和 lens/Invisible Parts 复用仍未完成；后续仍参考 `local/monaco-editor` 的 model/LSP 同步和 `local/typesetter` 的 source editor 职责边界，Source/Split 左侧、source lens、Invisible Parts strip 后续应共享同一套 source editor/LSP bridge。
- [x] 接入第一版 Source editor LSP client/transport 边界: Monaco/source document lifecycle 可以通过 bridge 生成 LSP `didOpen` / `didChange` / `didClose` 并转发给可替换 transport；completion/hover/definition/references/documentSymbol/codeAction/semanticTokens 只作为 transport request 发出；publishDiagnostics 只映射到已同步文档的 source markers；没有 request transport 时必须失败，不能返回假 completion/hover/definition/references/documentSymbol/codeAction/semanticTokens。
- [x] 接入第一版 main 侧 Tinymist LSP stdio transport 底座: 使用标准 `Content-Length` JSON-RPC framing 启动 `tinymist lsp` 风格进程，支持 request/notification、server notification、pending request 清理和 UTF-8 Content-Length；默认 dev 参数指向 `local/tinymist`。这只是进程/协议底座，本身不代表 initialize/workspace lifecycle 或 Monaco UI。
- [x] 优化 dev Tinymist LSP 启动策略: 支持 `TYLINA_TINYMIST_LSP_COMMAND` 显式指定命令，并优先复用 `local/tinymist/target/debug/tinymist` 已构建 binary，缺失时才回退 `cargo run --manifest-path local/tinymist/Cargo.toml -p tinymist-cli -- lsp`，避免每次真实 smoke 都冷启动编译。`tinymist` CLI 来自 `tinymist-cli` package，不是 `tinymist` lib package。
- [x] 接入第一版 Source editor LSP Electron IPC/preload 边界: main 注册 source editor LSP request/notification handlers，preload 暴露 `window.tylina.sourceEditorLanguageService`，并把 Tinymist LSP server notification 转发给 renderer；窗口关闭会清理 subscription；只订阅 notification 不会启动 Tinymist LSP，第一次 renderer request/notification 才懒创建 transport。这只是 IPC 接线，不代表 renderer client 已经完成 LSP lifecycle 或 Monaco 语言功能。
- [x] 接入第一版 renderer Source editor LSP IPC transport/session: renderer `SourceEditorLanguageServiceClient` 通过 preload bridge 发送标准 `initialize` / `initialized`、Source/Split 当前 document 的 `didOpen` / `didChange` / `didClose`、completion/hover/definition/references/documentSymbol/codeAction/semanticTokens request，并把 `publishDiagnostics` 映射成已同步 document 的 source markers；Document-only 默认不启动 LSP sync。这还没有确认完整 Tinymist resources/package cache 初始化协议。
- [x] 接入第一版 workspace Typst memory files LSP sync: Source/Split sync 时不只 open 当前 Monaco document，也会把 workspace 内其他 `.typ` 文件作为 LSP memory documents open/change，并在回到 Document mode 时关闭这一组 workspace documents，避免 imported Typst 文件在真实 Tinymist completion/diagnostics 里缺失。资源文件、bibliography、font、package cache 和非 `.typ` model lifecycle 仍未完成。
- [x] 接入第一版 Tinymist server request/configuration 响应: main stdio transport 能处理 Tinymist 发来的 server-to-client request 并回标准 JSON-RPC response；main service 对 `workspace/configuration` 返回已确认的 Tinymist client config；renderer initialize 声明 `workspace.configuration` 并传入同一组 `initializationOptions`。这只是让真实 Tinymist LSP 握手少一个协议缺口，不代表 memory files/resources/package cache lifecycle 或真实 completion/hover 质量已经完成。
- [x] 接入第一版真实 Tinymist LSP smoke: 新增 opt-in `pnpm test:lsp-smoke`，显式启用 `TYLINA_REAL_TINYMIST_LSP_SMOKE=1` 时启动真实 `local/tinymist/target/debug/tinymist lsp`，完成 initialize/initialized、main + imported `.typ` didOpen，验证 imported symbol 的 completion/hover 响应、definition/references、documentSymbol、codeAction request、semanticTokens full token data，并验证真实 `textDocument/publishDiagnostics` 会在语法错误时发布、修复后清空。这个 smoke 已在本机真实 `tinymist-cli` binary 上通过；它不代表 diagnostic hover、document symbol outline UI、codeAction 质量、语义高亮主题质量、resource/package cache 或 Monaco UI 质量已完成。
- [x] 接入第一版 Monaco diagnostics markers: renderer session 收到的 LSP diagnostics source markers 会按当前 Monaco model URI 过滤，转换成 UTF-16 line/column marker，并用独立 owner 写入 Monaco `setModelMarkers`；隐藏 Source/Split 或销毁 model 时会清理 markers。无错误时仍不显示常驻 diagnostics/status 面板；这不代表 completion、hover、codeAction、语义高亮质量、diagnostic hover 或真实 workspace/package lifecycle 已完成。
- [x] 接入第一版 Monaco completion/hover provider bridge: Source/Split 的 Monaco provider 会按当前 model URI 和已 open document 判断是否可请求 LSP，把当前 position 转为 source offset，经 renderer session client 发出 completion/hover request，并把 LSP response 转成 Monaco suggestions/hover；请求失败只返回空结果，不生成假 completion/hover。
- [x] 接入第一版 Monaco document symbols provider bridge: initialize 声明 hierarchical document symbols；Monaco provider 只在当前 URI 匹配且 LSP session 已 open 时请求 `textDocument/documentSymbol`，把嵌套 LSP `DocumentSymbol[]` 转为 Monaco document symbols，缺 session、未 open、request 失败或 response 非法时返回空，不造假 outline。
- [ ] 补齐真实 Tinymist LSP 或 Tinymist-style language-service transport 的剩余质量: 长期服务已能接入 Source/Split 的 diagnostics、completion/hover/definition/references/documentSymbol、codeAction 和 semanticTokens 通道；下一步继续验证真实 workspace/untitled/project/memory files/resources/package cache、imported file model URI、真实 completion/hover/definition/references/documentSymbol/codeAction 质量、diagnostic hover、语义高亮主题质量，以及 source lens 和 Invisible Parts strip 复用同一 client，不各自写正则补全或假 diagnostics。
- [x] 补测试栈，至少能跑 TypeScript 单元测试。
- [x] 固定当前 scaffold preview 和后续真实 Typst 预览之间的边界。
- [x] 建立最小 Document Intelligence Provider contract。
- [x] rendered hit 只发送 page coordinate、page size/page offset、render generation、source revision。
- [x] 设计稳定渲染完成事件，例如 `tylina:rendered` 或等价事件。
- [x] test mode 暴露 active mode、compile status、render generation、source revision、main file、page metadata。
- [x] test mode 暴露 first render pending / first render failed 首屏状态，方便验证首屏不会显示假文档；provider/resource/font/package 更细粒度进度后续再拆。
- [x] 写测试固定 rendered hit 不能包含 visible text、`textContent`、DOM text index。
- [x] 写 stale render 测试: 当前源码已变化但预览是旧版本时，点击不能调用 source mapping。
- [x] provider 缺失时只显示轻量 fallback，不伪造 source range。
- [x] 深读 Tinymist preview click-to-source 链路，记录当前第一条落地路线。
- [x] 深读 Tinymist `jump_from_click` / `jump_from_cursor` 语义。
- [x] 用最小 Typst 文档验证 page coordinate -> source range。
- [x] 给 `packages/document-intelligence` 添加 Node-only Tinymist sidecar adapter 测试和最小实现。
- [x] 让 Rust sidecar 和 TS/Electron bridge 支持 `compileToSvgPages`，返回真实 SVG 页面和 page metadata。
- [x] React renderer 使用 sidecar 返回的真实 SVG pages 替换 scaffold preview。
- [x] 真实 SVG preview 点击通过 Tinymist sidecar 写入 selected source range。
- [x] 普通段落点击后通过 Tinymist source offset -> rendered positions 显示 caret overlay。
- [x] rendered positions 返回 caret height，Document caret 会闪烁，并按当前位置 Typst text size 缩放。
- [x] TypeScript sidecar adapter 处理 JS/textarea UTF-16 offset 和 Rust/Tinymist UTF-8 byte offset 转换，覆盖中文前后的 offset。
- [x] 标题点击后通过 Tinymist sidecar 写入 selected source range，并显示 provider-backed caret。
- [x] inline math 点击后通过 Tinymist sidecar 写入 selected source range，并显示 provider-backed caret。
- [x] Document 点击得到 provider source range 后，Source mode source editor 定位到同一 source offset。
- [x] Document 点击得到 provider source range 后，Split mode 左侧源码定位到同一 source offset。
- [x] 接入第一版 Split active editing surface: 从 Source 进入 Split 时左侧 source editor 保持输入权；点击右侧真实 Document preview 后切到 Document surface/input bridge，键盘输入回写 Typst source、真实重编译成功并 remap caret，左侧 source editor 不再因 selection 同步抢焦点。截图: `/tmp/tylina-split-document-surface-input.png`。
- [x] 编译失败时保留上一版成功 SVG，并且旧预览点击不映射到当前坏源码。
- [x] 编译失败时显示底部轻量错误提示，不自动切模式，不泄漏 Electron IPC wrapper。
- [x] 把当前一次性 Tinymist JSON CLI/adapter 改成长生命周期 sidecar 或等价 session，支持内存文件更新后复用 compiler/world/cache/artifact。
- [x] 用真实编辑输入验证 compile/render 重新计算是由源码变更触发，并记录耗时；不能用 `cargo run` 或每次 spawn 的耗时冒充最终体验。
- [x] 不把当前 click-to-source/caret 验证冒充 Document mode 普通文本输入完成。
- [x] 完成第一个最小 source-backed Document mode 文本输入纵向切片: 真实预览点击折叠为 caret，普通字符输入、Enter 新行、Backspace 删除都会回写 main source，并在真实重编译成功后用 Tinymist source offset -> rendered positions 重新落位 caret。
- [x] 这个输入切片已用真实 Tinymist sidecar/provider 验证，不是 scaffold/test provider 冒充；英文和中文输入都已覆盖。
- [x] 扩展最小 source-backed Document mode 输入切片: Delete 删除光标后的字符，paste 插入或替换当前 source range，并继续在真实重编译成功后 remap caret。
- [x] 接入第一版共享 source patch history: Document 输入和 Source mode 源码修改都会记录 source patch，Document mode `Mod/Ctrl+Z` undo、`Mod/Ctrl+Shift+Z` 或 `Ctrl+Y` redo 会通过同一套 workspace history 恢复 source revision，并重新触发真实编译和 caret remap。
- [x] 合并连续普通 Document 文本输入事务: 多个单 code point 普通字符会进入同一个 source patch history group，一次 undo/redo 可以恢复或重做整段连续输入；Enter、paste、删除和移动光标后的输入不会并入这组连续输入。
- [x] 接入第一版 Document IME composition commit: composition 期间 keydown 不写入普通字符，`compositionend.data` 会作为一次 source patch 写回 main source，并在真实重编译后 remap caret。
- [x] 接入第一版 Document draft/committed source 分层: Document 输入先进入 draft，真实 Typst 编译成功后才 promote 到主 workspace/history；编译失败保留上一版成功 preview、source revision 和 history。
- [x] 用真实 Electron/CDP 验证中英文混合 draft: `$` 编译失败不会推进 source revision，旧 preview 仍可 click-to-source；中文+英文 composition commit 编译成功后 promote 并 remap caret。截图: `/tmp/tylina-document-draft-failed-retains-committed.png`、`/tmp/tylina-document-draft-success-promotes-mixed-zh-en.png`。这只是 draft/committed source 分层证据；最终 `$` / `#` / `@` / `<label>` 不应通过“先写坏 source 再失败回滚”完成，而应走自动 trigger lens-local draft。
- [x] 接入第一版非折叠 source range overlay: Source/Split 中的源码选区会写回 selected source range，并用 Tinymist source offset -> rendered positions 生成 Document preview 选择框；普通 Document 点击 collapsed range 仍显示 caret，不会留下假 selection。截图: `/tmp/tylina-source-selection-overlay-math.png`、`/tmp/tylina-document-click-caret-after-selection.png`。
- [x] 接入第一版 Document selected source copy/cut: copy 只从当前 main-file selected source range 写入 `text/plain`，不读 SVG/DOM 文本；cut 通过 pending draft 删除 range，真实编译成功后 promote 并 remap caret。截图: `/tmp/tylina-document-copy-selection.png`、`/tmp/tylina-document-cut-selection.png`。
- [x] 修正真实 shape click 的第一版完整 code expression range: 点击 `#rect(...)` 渲染出的矩形会返回包含 `#` 的完整 `#rect(width: 40pt, height: 20pt)` 非折叠 source range，并用 shape bbox 的左右边界生成 Document selection overlay；不是把非文本元素坍缩成空 caret，也不再只选中 `rect(...)` 调用体。截图: `/tmp/tylina-shape-click-source-range.png`、`/tmp/tylina-rect-complete-code-expression-range.png`、`/tmp/tylina-rect-complete-code-expression-source.png`。
- [x] 接入 provider unavailable 的用户可见轻量状态: 没有 preload/provider 时 root 标记为 `unavailable`，显示底部轻量 notice，不启用 Document 点击/键盘编辑；provider 可用时不显示 notice。默认 Typst fixture 覆盖中文和英文。截图: `/tmp/tylina-provider-unavailable.png`、`/tmp/tylina-provider-available.png`。
- [x] 接入第一版首屏加载/进度状态: provider-backed runtime 在 first render pending 时显示真实 loading/progress，不显示假 document placeholder，不启用 Document 点击/键盘编辑/source lens；first render 失败时显示错误空状态。真实截图: `/tmp/tylina-first-render-loading.png`、`/tmp/tylina-first-render-success.png`。
- [x] 修正真实 block math click 的粗 range 映射: 点击 display equation 内部会返回整个 equation body 的非折叠 source range，Document preview 显示 selection overlay，Source mode 同步选中 `x^2 + y^2 = z^2`。截图: `/tmp/tylina-block-math-source-range.png`。
- [x] 修正真实 figure body click 的粗 range 映射: 点击 `#figure(...)` 内部非文本主体会返回整个 figure 调用的非折叠 source range；Rust provider 和真实 sidecar 测试覆盖中英文混排 figure caption 与 JS/UTF-8 offset 转换。截图: `/tmp/tylina-figure-source-range.png`。
- [x] 接入 provider-backed source range -> rendered selection boxes: Source/Split 中跨源码行的中英文混排选区会由 Tinymist/Typst frame spans 生成多个 Document selection boxes，不再只用 range 起止点拼一个大矩形。截图: `/tmp/tylina-cross-line-selection-boxes.png`。
- [x] 接入第一版 provider-backed selection ladder: Rust provider 复用 Typst `LinkedNode` parent range 返回候选范围，sidecar/TS/Electron 保持中英文 UTF-16/UTF-8 offset 转换，当前扩选键盘入口已从旧的 `Alt+ArrowUp` 迁到 Primary+Shift+ArrowUp（macOS 为 `Cmd+Shift+ArrowUp`，其它平台通常为 `Ctrl+Shift+ArrowUp`），缩选键盘入口为 Primary+Shift+ArrowDown（macOS 为 `Cmd+Shift+ArrowDown`，其它平台通常为 `Ctrl+Shift+ArrowDown`）；中英混排文本从 `English` 扩到 `中文段落 English mixed words.`，`Typst` caret 扩到整行后可以缩回原 caret。Option/Alt 保留给 Invisible Parts Mode。截图: `/tmp/tylina-selection-ladder-mixed-text.png`、`/tmp/tylina-selection-ladder-primary-shift-down.png`。
- [x] 接入第一版 source lens live draft: 选区旁 `{}` 按钮打开局部 source textarea，输入会生成 source lens preview draft 并触发真实 Tinymist 编译；成功时更新 SVG 但不推进 committed source revision/history，失败时保留上一版成功 preview 且只在 lens 内显示局部错误；提交后才写入 source patch history，Escape 取消会恢复原 source 和 preview。source lens 输入已有 120ms debounce，快速输入中英文时只触发最终草稿编译。截图: `/tmp/tylina-source-lens-live-open-zh-en.png`、`/tmp/tylina-source-lens-live-preview-zh-en.png`、`/tmp/tylina-source-lens-live-error-local-only-zh-en.png`、`/tmp/tylina-source-lens-live-commit-zh-en.png`、`/tmp/tylina-source-lens-live-undo-zh-en.png`、`/tmp/tylina-source-lens-debounce-zh-en.png`。
- [x] 接入第一版 source lens 边缘定位: anchor 根据 provider selection box 在页面右边缘/下边缘翻转，真实 Electron/CDP 用 `右下中文 English lens` 验证 lens 保持在页面内，并位于选区左侧和上方。截图: `/tmp/tylina-source-lens-edge-positioning-zh-en.png`。
- [x] 接入第一版多文件 `#import` 后端能力: workspace.files 中的 imported Typst file 会进入真实 Tinymist sidecar，imported file 内的中英混排 source offset 可以映射到 rendered position，点击映射回来的 source range 归属 imported file；long-lived serve session 会移除本次 workspace 中消失的 memory file，不继续使用 stale import。
- [x] 接入第一版 `#include` 后端能力: workspace.files 中的 included Typst file 会进入真实 Tinymist sidecar，included file 内的中英混排 source offset 可以映射到 rendered position，点击映射回来的 source range 归属 included file；long-lived serve session 中更新 included memory file 会影响下一次真实编译。
- [x] 接入第一版跨文件 source lens 状态模型: imported workspace file 的中英混排 selected source range 可以打开 source lens 草稿，草稿只更新对应 imported file 的 compile workspace，不改写 main source；提交后形成 `dep.typ` 的 source patch history，undo 可还原 imported file。App compile request key 已覆盖非 main file draft 内容，避免 imported file lens 输入不触发重编译或接收旧 draft 编译结果。真实窗口多文件入口仍待文件树/打开项目补齐。
- [x] 接入第一版跨文件 Source/Split fallback 状态模型: 当 selected source range 属于 imported file 时，Source/Split pane 会显示该 file 的源码并定位 selection；在 pane 中编辑 imported file 会生成该 file path 的 source patch，main source 不被改写，undo 可还原 imported file，pane 不会在编辑后跳回 main file。真实窗口多文件入口仍待文件树/打开项目补齐。
- [x] 接入第一版 Source/Split 源码选区滚动可见性: 长源码里切回 Source/Split 时会按当前 selected source range 滚动 source editor，避免选区停在不可见区域；真实 Electron/CDP 用 `远处中文 English target` 验证。截图: `/tmp/tylina-source-pane-selection-scroll-zh-en.png`。
- [x] 接入第一版 workspace SVG image resource 编译链路: `workspace.resources[].contentsBase64` 会通过 TypeScript sidecar client 传给 Rust sidecar，并写入 Tinymist MockWorkspace bytes；真实 `#image("asset.svg")` 可以编译成 SVG page。当前只验证内存 SVG image resource，不代表图片/数据/字体/包缓存完整 UX 完成。
- [x] 补齐 workspace SVG image resource 的中英混排 source mapping 回归: `#image("asset.svg")` 的 source range 可以生成真实 selection box，点击 image box 会回到完整 image 调用；Rust 和 TypeScript long-lived sidecar client 都覆盖中文前置文本、English 文本和资源 bytes。
- [x] 接入第一版 workspace data resource 编译链路: `read("data.txt")` 和 `csv("items.csv", row-type: dictionary)` 可以从内存 data resource bytes 参与真实 Typst 编译；long-lived sidecar session 中更新 CSV data resource 会影响下一次编译结果。当前只验证 text/CSV 内存 data resource，不代表完整数据文件 UX 或 JSON/YAML/TOML 全覆盖。
- [x] 接入第一版 Document Shift+Left/Right selection: 已有 caret 的 Document 文本位置按 Shift+Left/Right 生成 source-backed 非折叠 range，保留 anchor/focus 以支持连续扩选和反向缩选，渲染高亮仍走 provider source range -> rendered selection boxes，不读 SVG/DOM 文本。真实 Electron/CDP 已验证中文段落点击后 Shift+Right 选中 source 字符 `览`，Document 显示 selection box，Source mode 同步选中同一 source range。截图: `/tmp/tylina-document-shift-arrow-selection-cjk.png`、`/tmp/tylina-document-shift-arrow-selection-cjk-source.png`。
- [x] 接入第一版 Document mouse drag selection: pointer down/up 两端各走 provider rendered page point -> source range，再合成同文件 source-backed range，渲染高亮继续走 provider source range -> rendered selection boxes，不读 SVG/DOM 文本。真实 Electron/CDP 已验证中文段落拖选后 Document 显示 selection box，Source mode 同步选中 `样例，用来验证中英`。截图: `/tmp/tylina-document-drag-selection-cjk.png`、`/tmp/tylina-document-drag-selection-cjk-source.png`。
- [x] 接入第一版 Document mouse drag 实时反馈: pointer move 超过点击阈值后会继续用 provider rendered page point -> source range 更新同文件 source-backed range，并用 request id 避免异步 move 结果乱序覆盖；释放鼠标前已经能看到 provider-backed selection box。真实 Electron/CDP 已验证中文段落拖动中高亮，截图: `/tmp/tylina-document-drag-live-selection-cjk.png`、`/tmp/tylina-document-drag-live-selection-cjk-released.png`。
- [x] 接入第一版 Document Shift+Click selection: 已有 source-backed caret/selection 时，Shift+Click 会用点击处 provider rendered page point -> source range 作为 focus，从原 anchor 扩选出同文件 range；没有现有 selection 时退回普通 click，不伪造 anchor。真实 Electron/CDP 已验证中文段落 Shift+Click 后 Document 高亮并同步 Source mode 选中 `样例，用来验证中英文混排。`。截图: `/tmp/tylina-document-shift-click-selection-cjk.png`、`/tmp/tylina-document-shift-click-selection-cjk-source.png`。
- [x] 接入第一版 Document double-click 文本选词: 双击仍先走 provider rendered page point -> source range，然后只在对应 source file 里选择 identifier-like run 或连续 CJK run；不读 SVG/DOM 文本，不把结构对象双击冒充完成。真实 Electron/CDP 已验证英文 `Typst` 和中文 `中文预览样例` 双击选中，并同步 Source mode。截图: `/tmp/tylina-document-double-click-word-english.png`、`/tmp/tylina-document-double-click-word-cjk.png`、`/tmp/tylina-document-double-click-word-cjk-source.png`。
- [x] 接入第一版 Document Shift+Up/Down selection: 已有 caret/selection 时按当前 source line/column 移动 focus，保留 anchor/focus 以支持向上扩选、向下缩回或继续向下扩选；渲染高亮仍走 provider source range -> rendered selection boxes，不读 SVG/DOM 文本。这只是 source 行列版，不是最终视觉行扩选。真实 Electron/CDP 已验证中英混排三行文本 Shift+Up 后 Document 高亮并同步 Source mode。截图: `/tmp/tylina-document-shift-up-selection-cjk.png`、`/tmp/tylina-document-shift-up-selection-cjk-source.png`。
- [x] 接入 input bridge 的非 composing `input` fallback: 如果真实输入法最终文本通过 textarea value 或 `InputEvent.data` 到达，而不是只放在 `compositionend.data`，也会走 composition commit source patch；preedit/composing 阶段不清空 bridge value。真实 Electron/CDP 已验证 bridge input 提交 `输入法` 后 source 和 Document 渲染更新。截图: `/tmp/tylina-document-ime-input-event-cjk.png`、`/tmp/tylina-document-ime-input-event-cjk-document.png`。
- [ ] 用真实 macOS/系统中文输入法复现并修复 Document mode 不能输入中文的问题；`compositionend` 单测、CDP 手造 composition 事件和 CDP 手造 input event 只能证明事件路径，不能作为候选条、preedit、确认/取消、回车/空格选词和 Backspace 改候选的最终验收。
- [ ] 用真实鼠标和键盘复查 Document mode 鼠标拖选、拖动中反馈、Shift+Left/Right 选区和反向缩回；旧 CDP 截图证明第一版 provider-backed 路径存在，但不能掩盖真实用户路径里事件被截留、焦点丢失或 input bridge 干扰的问题。
- [ ] 继续用纵向切片暴露并回填真实平台 IME/composition 全路径、更完整 selection/scroll 同步、更完整 source lens positioning 和错误恢复缺口。
- [x] 做一次真实窗口或 CDP 截图检查，确认真实 Document 输入后 SVG 仍铺满可用宽度、caret 可见且中文/英文渲染正常。截图: `/tmp/tylina-document-input-cjk.png`。
- [x] 做一次真实窗口或 CDP 截图检查，确认 Document Delete 和 paste 后 source、重编译和 caret remap 都正常。截图: `/tmp/tylina-document-delete-paste-cjk.png`。
- [x] 做一次真实窗口或 CDP 截图检查，确认 Document 输入后 undo/redo 会恢复/重做 source、等待真实重编译，并把 caret remap 到页面。截图: `/tmp/tylina-document-undo-redo.png`。
- [x] 做一次真实窗口或 CDP 截图检查，确认连续输入 `abc` 后一次 undo 恢复原 source、一次 redo 恢复 `Hello abcworld.`，并在真实重编译后 remap caret。截图: `/tmp/tylina-document-merged-undo-redo.png`。
- [x] 做一次真实窗口或 CDP 截图检查，确认中文 composition commit 后 source 变成 `中文输入光标继续。`，composing keydown 不误写入，真实重编译后 caret remap 到页面。截图: `/tmp/tylina-document-ime-composition-cjk.png`。
- [x] 接入第一版 Document input bridge: Document mode 有真实 focusable textarea 承接键盘、剪贴板和 IME composition；普通页面点击会把焦点留给 input bridge 并避免浏览器默认焦点抢走，source lens/按钮/textarea 等真实控件不受这条逻辑影响。真实 Electron/CDP 已验证中文段落点击后 input bridge 保持 focused，composition commit 写入 `输入法`，真实重编译成功后 caret 节点仍存在。截图: `/tmp/tylina-document-ime-bridge-cjk.png`、`/tmp/tylina-document-ime-bridge-cjk-source.png`。
- [x] 接入第一版 IME preedit draft 编译路径: composing input 不走 keydown 普通字符提交，而是把 `ni` 这类 preedit 写进 rollback-only document composition preview draft，触发真实 Typst 编译/渲染；committed workspace/source revision/history 不前进，compositionend 最终中文替换原始 range 并丢弃 preedit。截图: `/tmp/tylina-document-ime-preedit-rendered.png`、`/tmp/tylina-document-ime-commit-replaces-preedit.png`。
- [x] 接入 provider position kind: Rust/TS sidecar 的 `renderedPositionsForSourceOffset` 会区分 `text` caret position 和 `element` edge position；renderer 只把 `text` 画成 Document caret。旧的 `element` -> selection ladder fallback 已删除，后续非文本结构选择必须走显式 hit / DocumentTarget / 边界 probe。
- [x] 修正 selection ladder 的 code expression 边界 probe: `#rect(...)` 这类 code expression 的显式 Arrow/Backspace/Delete 边界 probe 能返回包含 `#` 的完整 expression，并跳过同起点短前缀候选；这不再作为 collapsed caret 缺失 text position 时的自动 fallback。
- [x] 接入第一版 Up/Down 到结构行的 code expression probe: 从相邻文本行按上/下方向键落到最近非空 `#rect()` / `#rect(fill: blue)[test]` 这类结构行时，会先用 provider selection ladder 选中完整 code expression，而不是继续按源码行列生成不可见/错误 caret。完整视觉行导航、结构内部文本进出和复杂对象仍归 DocumentTarget code navigation。
- [x] 接入第一版 source selection trap guard并删除自动结构 fallback: source range -> rendered selection boxes 之前会跳过纯空白 range 和未闭合 code prefix range；renderer 也不再把 collapsed caret 的 element/空 positions 自动升级成 structure selection。真实 Electron/CDP 验证 Split 里选中单个空格时右侧 preview 不画 selection box，选中单个 `#` 不画 selection box，完整 `#rect(width: 28pt, height: 14pt)` 仍画 selection box，Document-only 从完整结构 selection 按 Left 后不会退化成 `#` selection。截图: `/tmp/tylina-split-selected-space-guarded.png`、`/tmp/tylina-split-hash-prefix-guarded-full-rect-ok.png`、`/tmp/tylina-document-left-from-rect-no-hash-selection.png`。
- [ ] 补完整 DocumentTarget code navigation: 从完整 `#rect(...)` selection 按 Left/Right/Up/Down 后必须能离开、进入内部 text target 或选中相邻结构；`#rect()[text]`、`#rect(.., [text])`、`#figure(.., caption: [xxxx])` 等不能只靠第一版 prefix guard。
- [ ] 补完整 whitespace/empty target 体验: Split/Source 可以自由选择或输入空格，右侧 Document preview 已不再把单个空格画成 selection；后续空格、连续空格、空行、空标题、空列表项和 marker 后空内容都要进入有效字符占位符锚点方案，不能靠不显示 overlay 作为最终体验。
- [x] 修正第一版 code expression active range 边界: `#rect(...)`、`#figure(...)`、`#image(...)` 等 code expression 作为结构对象被选中或 Source/Split 高亮时，provider/sidecar 返回包含 `#` 的完整 expression，而不是只覆盖 `rect(...)` / `figure(...)` / `image(...)` 函数调用体。Rust source mapping、一次性 CLI、long-lived sidecar client 和 TS UTF-16/UTF-8 转换测试都覆盖；真实 Electron/CDP 已验证 rendered `#rect(...)` click 后 Document selection 和 Source mode source editor selection 都是完整 `#rect(width: 40pt, height: 20pt)`。截图: `/tmp/tylina-rect-complete-code-expression-range.png`、`/tmp/tylina-rect-complete-code-expression-source.png`。
- [ ] 继续补齐 code expression active range 的真实窗口矩阵: Split 左侧浅高亮、`#figure(...)` / `#image(...)` 桌面路径、copy/delete/source lens/undo/error recovery 都要用真实窗口或 CDP 验证，不能只凭 `#rect(...)` 单个纵向切片宣称完整结构对象 UX 完成。
- [x] 接入第一版 Split 左侧 source mirror caret: 右侧 Document surface 有 collapsed provider-backed caret/source offset 时，左侧 source pane 失焦状态也显示同一 offset 的非交互镜像光标；非折叠 range 继续显示 mirror selection。左侧获得焦点后仍保留 source editor 原生 caret/selection/IME 行为，不用 Document 的 structure selection 规则覆盖 Source surface。
- [x] 接入第一版 Document `$` 自动 inline math source lens trigger: 在 provider-backed text caret 输入 `$` 时打开 lens-local draft `$$`，初始 textarea 选区位于两个 `$` 中间，Document caret 隐藏，preview draft 走真实 Typst 编译；Enter 成功提交为 source patch。真实 Electron/CDP 验证点击真实 glyph bbox 后触发 lens、编译保持 success，并提交到 Source 为 `= T$$ylina`。截图: `/tmp/tylina-inline-math-trigger-lens.png`。
- [x] 接入第一版 Document `#` 自动 code/script source lens trigger: 在 provider-backed text caret 输入 `#` 时打开 lens-local draft `#`，初始 textarea 选区在 `#` 后，Document caret 隐藏；未完成的 code/script draft 编译失败时只在 lens 内显示局部错误、commit disabled、不显示全局错误，Escape 取消后 Source 仍是原始 committed source。截图: `/tmp/tylina-code-trigger-lens-local-error.png`。
- [x] 接入第一版 Document `@` 自动 reference/citation source lens trigger: 在 provider-backed text caret 输入 `@` 时打开 lens-local draft `@`，初始 textarea 选区在 `@` 后，Document caret 隐藏；未完成 reference draft 编译失败时只在 lens 内显示局部错误、commit disabled、不显示全局错误，Escape 取消后 Source 仍是原始 committed source。真实 Electron/CDP 验证点击真实黑色 glyph bbox 后触发 lens，并确认取消后 source unchanged。截图: `/tmp/tylina-reference-trigger-lens.png`。
- [ ] 继续实现可附着 `<label>` 的自动 trigger lens: 真实 Document-only 路径下，用户点击/键盘移动到 heading 尾部、可附着对象尾部或结构 selection 后输入 `<`，必须打开 lens-local `<>` draft，不先写入主 Document source，也不让主 Document 进入坏编译状态；主页面保持上一版成功 preview，确认成功才提交 source patch，Escape/取消/失败离开都不污染 source。验收必须用真实 Document 点击/键盘路径和截图证明，不能用手造 editor state、Source 侧设置 caret 或单元测试冒充完成。
- [ ] 补齐 `$` 自动 inline math lens 的最终体验: 单行自适应 UI、圆形 check/x icons、Escape 取消截图、blur finish、lens 内 source/rendered caret 双向同步、中文/英文/数学混排和 block math/trailing label。
- [ ] 补齐 `#` 自动 code/script lens 的最终体验: 单行到多行自适应 UI、Tinymist completion/hover/diagnostics、可输入 function call/变量/`set`/`show`/`let`/`import`，编译成功后 Enter/check 才提交，失败/取消不污染 source。
- [ ] 补齐 `@` 自动 reference/citation lens 的最终体验: 单行自适应 UI、Tinymist label/citation completion、hover/diagnostics、成功可提交、失败/取消不污染 source，并处理和 trailing label、普通文本 `@`、escape `\@` 的边界。
- [x] 接入第一版 Document selection Enter/Shift+Enter/Cmd+Enter 路由: 普通文本 selection 下裸 Enter 打开 selection lens，不再用回车替换选区；Shift+Enter 用换行替换当前选区；Cmd+Enter 向下插入新行并跳转；lens 内 Cmd+Enter 插入换行而不是提交。真实 Electron/CDP 已验证 source 结果、lens state 和截图。截图: `/tmp/tylina-selection-enter-lens-shortcuts.png`。
- [ ] 补完并验收 Document/Lens 换行快捷键全矩阵: Document text caret 模式下 Shift+Enter 输入换行，Cmd+Enter 向下插入新行并把 caret 跳到新行；普通文本 selection 下裸 Enter 统一打开 selection lens，不能用回车替换当前选区；Shift+Enter 才用一个换行替换当前选区内容；Cmd+Enter 也向下插入新行并跳转。Lens 内只有 Enter/check 提交，Cmd+Enter 和 Shift+Enter 都是在 lens draft 中插入换行，不能沿用旧的 Cmd/Ctrl+Enter 提交行为；还需要补 lens 内 Shift+Enter、text caret Shift+Enter、跨平台 Primary+Enter 映射和失败 draft 时 Enter/check 不提交的真实窗口验收。
- [ ] 重做 Document 方向键、Enter、Backspace/Delete 的 target-aware 行为验收: 普通文本是 caret 和文本编辑；非文本可见对象是 structure selection；裸 Enter 在 text selection 和 structure selection 上都打开 selection lens，在文本 caret 才是换行/续写；Backspace/Delete 在文本、文本 selection、结构 selection、空结构上分别执行可见且可编译的删除、合并、退化或 lens/Source fallback，不能删除看不见的 anchor，不能让 caret 消失，也不能只按源码 offset 猜。
- [x] 第一版拆出 source lens UI: `SourceLensButton` / `SourceLensEditor` 已移到 `source-lens-ui.tsx`，`source-lens.ts` 保留 source lens draft/trigger 状态逻辑，避免继续把 lens UI 追加到 `App.tsx`。
- [ ] 继续拆分 `apps/desktop/src/renderer/src/App.tsx`: PreviewPane/document overlay、Document input bridge/keyboard routing、SourcePane 仍应分文件；当前 App 仍接近 2000 行，后续 lens UI、DocumentTarget 或 input bridge 大改前不能继续堆条件分支。

## 推荐 goal 描述

后续要让 Codex 长时间推进实现时，可以使用类似下面的 goal。它故意保留完整目标，避免只做 UI 或只做测试。

```text
实现 Tylina 的 Typora-like Typst 编辑器路线，严格以 docs/agents/roadmap.md 和 todos.md 为准推进。每一步都必须保持 Typst source 是唯一真实数据源，Document mode 是默认体验，真实编辑能力走 Typst/Tinymist-aware provider，不使用 SVG textContent、可见文本、DOM 顺序、debug span 或测试 provider 冒充 source mapping。Phase 是能力轨道，不是瀑布，也不是强行并行；按最自然的依赖顺序推进。对强相关能力，允许用后续用户功能的最小纵向切片反向暴露并修正前置问题。优先推进测试栈、真实 Typst 编译/渲染、render metadata、stale render 防护、Tinymist/Typst 风格 page coordinate -> source range provider，同时尽早尝试 Document mode 的 caret、普通文本输入、Enter 新行续写、Backspace/Delete/paste、IME/composition、undo/redo、Document/Source/Split 同步、selection ladder、source lens、多文件/资源/package fixtures、第三方包 Level 3 支持和桌面能力。每个行为功能先写失败测试，再实现；涉及 UX 的阶段必须用真实窗口或 Playwright 截图验证文字、caret、selection、source lens、页面间隔、错误提示和模式切换没有遮挡或误导。实现过程中可以更新 docs/agents 来纠正计划、记录限制和同步 todos，但不能写未确认的协议细节。最终目标是可验证地接近“Typst 版本的 Typora”。
```

## Phase 0: 独立仓库和桌面壳

- [x] 初始化独立 git repo。
- [x] 安装并使用 `pnpm`。
- [x] 建立 pnpm workspace。
- [x] 初始化 Electron + Vite + React 桌面应用。
- [x] 添加 Document / Source / Split scaffold。
- [x] 添加 `docs/agents/`。
- [x] 运行 `pnpm install`。
- [x] 运行 `pnpm typecheck`。
- [x] 运行 `pnpm build`。
- [x] 启动 `pnpm dev` 做桌面窗口 smoke，并手动停止进程。
- [x] 阅读 Codex 会话 `019f25f8-78d4-7342-b575-6a27b8532e24` 的详细记录。
- [x] 阅读 `local/typst.ts` 当前 `tylina` 分支 git log。
- [x] 阅读 `local/typst.ts/projects/tylina/docs/agents`。
- [x] 确认旧原型已经撤回 SVG 文本 source mapping。
- [x] 确认 `local/` 下参考仓库和大语料不会提交入库。

## Phase 1: 测试栈和文档智能边界

- [x] 选择并接入最小 TS 测试栈。
- [x] 添加 `pnpm test` 或等价命令。
- [x] 定义 rendered hit 类型。
- [x] 定义 source range 类型，只能由 provider 返回。
- [x] 定义 provider unavailable 的轻量 UI 状态。
- [x] 定义初始 first render pending / first render failed 的 UI 状态；这些状态不能显示假文档、假 caret 或可点击假 range。
- [x] 定义 stale render 防护状态。
- [x] 定义 compile failed 的轻量 UI 状态。
- [x] 定义最小 workspace 状态: root、main file、files/resources、source revision、render generation。
- [x] 定义最小 history 方向: source patch、resource patch、mode/view state 后续都进入同一套事务历史。
- [x] 添加稳定渲染完成事件或测试钩子。
- [x] test mode 暴露 active mode、compile status、render generation、source revision、selected source range、page metadata。
- [x] 添加 rendered hit contract 测试。
- [x] 添加 provider 缺失测试。
- [x] 添加 stale render 测试。
- [x] 添加测试，防止 SVG visible text 路径回归。
- [x] 当前 preview 文案或代码命名要明确是 scaffold，不是真实 Typst preview。
- [x] 添加首屏状态测试: first render pending 时显示加载/进度状态，Document 点击/键盘编辑/source mapping 都不可用；first render failed 时不回退到 scaffold preview。
- [x] `backend-readiness.md` 更新 Phase 1 完成后当前仓库真实具备的能力。
- [ ] 运行 `pnpm typecheck`、`pnpm build`、测试命令。

## Phase 2: 真实 Typst 编译和渲染

- [x] 决定第一版编译/渲染路线: sidecar 输出 SVG，React renderer 显示 SVG pages。
- [x] 接入真实 Typst 编译。
- [x] 接入真实 Typst 渲染。
- [x] 建立 compile service / render service 边界，App 不直接绑定某个 backend。
- [x] 最小 source 能通过 sidecar 生成真实 SVG 页面。
- [x] React renderer 使用真实 SVG 页面替换 scaffold preview。
- [x] source 修改只在 source 变化后触发重新编译，不做定时刷新。
- [x] 记录 page metadata。
- [x] 记录 source revision。
- [x] 记录 render generation。
- [x] 编译失败时保留上一版成功 SVG。
- [x] 第一次成功渲染前显示真实 loading/progress；没有任何成功预览时的编译失败显示错误空状态，不回退 scaffold。
- [x] 编译失败时显示轻量错误，不自动切模式。
- [x] 无错误时不显示常驻 diagnostics/status。
- [ ] render result 暴露 page index、page size、page offset。
- [ ] 记录 renderer session、element path、visual bound 只能辅助 UI，不能替代 source mapping。
- [x] 真实窗口或 Playwright 截图检查页面外部没有明显边框、阴影、大留白。
- [x] 多页之间使用窄浅灰分隔，优先接近 `#fafafa`。
- [x] 启动时真实截图和测试确认: first render 完成前不显示假 document placeholder；first render 失败不回退 scaffold preview。截图: `/tmp/tylina-first-render-loading.png`、`/tmp/tylina-first-render-success.png`。
- [ ] 文档记录本阶段路线和限制，不把旧 Web 原型能力写成当前能力。

## Phase 3: Tinymist/Typst 风格 provider spike

- [x] 阅读 `local/tinymist/crates/typst-preview` 的 `src-point` / frame loc 链路。
- [x] 阅读 `local/tinymist/crates/tinymist-query/src/jump.rs`。
- [ ] 阅读 `local/typst/crates/typst-ide` 的 jump 语义。
- [x] 验证 Tinymist-style provider 能否在当前独立 repo 中以最小方式调用。
- [x] 决定第一条真实 spike 路线: 先用 Tinymist crates adapter 验证 source mapping；后续再决定生产 sidecar/LSP 边界。
- [ ] provider 至少规划 rendered point -> source range、source range -> rendered position、diagnostics、memory files、selection ladder candidates。
- [x] 给定 page/x/y 返回结构化 source range 的最小 Rust 集成测试。
- [x] 给定 source offset 返回 rendered positions 的最小 Rust 集成测试，并走 Tinymist `jump_from_cursor`。
- [x] 提供实验性 Rust sidecar JSON CLI，覆盖 rendered hit -> source range 和 source offset -> rendered positions。
- [x] 提供实验性 TypeScript Node sidecar provider adapter，能调用 Rust CLI 完成 source offset -> rendered positions 和 rendered hit -> source range。
- [x] 将 sidecar provider 接入 Electron main IPC 和 preload bridge。
- [x] sidecar/provider/bridge 支持 compile -> SVG pages，作为真实 renderer 接线前置。
- [x] 普通文本命中接近 glyph/span offset 语义的最小重复文本测试。
- [x] 把 sidecar provider 接到 renderer 真实预览点击消费层。
- [x] 标题 click-to-source 成功。
- [x] 普通段落 click-to-source 最小 fixture 成功。
- [x] inline math click-to-source 成功。
- [x] provider 不可用时不伪造 range。
- [x] render generation 与 source revision 不一致时不映射。
- [ ] 文档记录 provider 的真实限制和下一步，不把猜测写成结论。

## Phase 4: Click-to-source 和 caret

- [x] Document mode 点击标题后显示 caret 或 selected source range。
- [x] Document mode 点击普通段落后记录真实 selected source range。
- [x] Document mode 点击普通段落后显示可靠 caret。
- [x] Document mode 点击数学公式后定位 source 或显示合理 fallback。
- [x] caret 位置来自 provider 的真实结果，不来自 SVG 文本。
- [x] caret 会闪烁，且高度来自 provider 返回的当前位置 text size，不写死 CSS 高度。
- [x] caret overlay 以 provider 返回的 insertion x 坐标为中心，不把 2px 光标条左边缘贴到 x；真实 Electron/CDP 已量测英文、中文、中文后英文字符边界，水平差为 0px 或 0.0078px 亚像素误差。截图: `/tmp/tylina-caret-offset-recheck.png`、`/tmp/tylina-caret-cjk-boundaries.png`。
- [x] 中文 caret 竖直位置按真实 TextItem glyph visual bbox 居中，caret 高度仍跟当前位置 text size 走；`文|混` 局部截图里黑字 bbox 为 `y=92..135`、蓝色 caret 为 `y=90..137`，不再整体偏上。截图: `/tmp/tylina-caret-cjk-vertical-fixed.png`、`/tmp/tylina-caret-cjk-vertical-fixed-crop.png`。
- [x] 文本 selection box 高度和 bottom 与 caret 使用同一套 provider-backed text metrics；中文拖选和 Shift+Right 选区不再只覆盖字形上半部分。截图: `/tmp/tylina-selection-height-cjk.png`、`/tmp/tylina-document-shift-right-selection-height-cjk.png`。
- [x] 非折叠 source range 会显示 provider-backed selection overlay，不虚构成细 caret；第一版已用 Source/Split 源码选区和 Tinymist start/end rendered positions 验证。
- [x] 真实 preview click 中 provider 直接返回粗 range 的第一版 fixture: 点击 rendered `#rect(...)` shape 会选中对应函数调用 source range，并用同一条 overlay 路径覆盖非文本元素。
- [x] 真实 preview click 中 provider 直接返回 display equation 的粗 range fixture: 点击 block math 内部会选中整个 equation body，并用同一条 overlay 路径覆盖数学块。
- [x] 真实 preview click 中 provider 直接返回 figure 的粗 range fixture: 点击 `#figure(...)` 内部非文本主体会选中整个 figure 调用；fixture 同时覆盖中文和英文 caption。
- [x] provider-backed source range -> rendered selection boxes 支持跨源码行/跨视觉行的中英文混排选区，不再由前端只用 start/end 两个 caret 点合成单个大框。
- [x] provider-backed selection ladder 已覆盖第一版跨元素 range: 从 figure caption 里的 `English` 文本可以扩到包含 `rect(...)` 和 `caption: [图注 English mixed]` 的 bounded `figure(...)` 调用，且不会吞掉后续普通段落；Rust provider、JSON CLI 和 TypeScript long-lived sidecar client 都有回归。
- [ ] 继续补更复杂结构的粗 range fixture，例如 package 输出、theorem body、CeTZ/Fletcher 调用和更多 selection ladder 跨元素 range。
- [x] Source mode 能同步定位当前 source range。
- [x] Split mode 能同步定位当前 source range。
- [x] Split mode 默认左源码、右预览。
- [ ] 模式切换使用低视觉权重的小图标按钮。
- [x] E2E 或真实渲染测试验证点击后 caret/selection 可见。
- [x] 真实窗口或 Playwright/CDP 截图检查 selection/caret 不遮挡文本。
- [x] 补 CJK 字体发现/字体 fallback，避免中文真实渲染时显示 tofu 方框。
- [ ] packaged/native sidecar 阶段补 macOS/Windows/Linux 字体发现验收。

## Phase 5: Document mode 基础输入

- [x] 实现第一版 Document mode 的 draft / committed source 分层。
- [x] 普通文本输入先写入 draft，真实重编译成功后 promote 到 main source 并推进 source revision；等待成功前保留上一版成功 SVG。
- [ ] 接入 Tinymist/Typst source context 作为内置 marker 判定基础: 当前 offset 的 Markup/Math/Code mode、identifier 边界、label/reference context 和 on-enter 语义不能靠前端正则硬猜。
- [ ] 建立 preview anchor / 占位 span 机制: 空标题、空列表、空枚举、空术语项、连续空段落和空样式 run 都能通过真实 Typst 编译得到稳定 caret position/height，不靠相邻行长期猜坐标。
- [ ] Preview anchor 只能存在于 preview draft 或 mapping query；不得写入 canonical source、undo history 或 Source/Split 用户源码；anchor span 不能被当作用户 source range。
- [ ] `=`, `-`, `+` 空结构必须通过 preview-only 占位符号/anchor 产生真实文本 span 或等价 bounds，让 provider 返回准确 caret；旧的 marker/相邻行 fallback 只能算第一版过渡，不能作为最终完成。
- [ ] 建立 DocumentTarget 导航模型: 点击或方向键落在可编辑文本时显示 text caret；落在非文本但可见的对象/块/图形/公式块/figure/table/CeTZ/Fletcher 等 visible part 时显示 structure selection；普通 Document caret 移动只在 visible editable/selection targets 之间移动，默认跳过 invisible source。
- [ ] DocumentTarget 导航模型必须覆盖 invisible source: Left/Right/Up/Down 或 Backspace/Delete 从 visible target 边界遇到 `#pagebreak(...)`、`#set text(red)`、`#let x = 1`、局部 `#show`、comment 或 metadata 时，不能画假 caret 或静默删除；必须先打开明确可见的 page-between strip 或页内 source lens-like editor。
- [ ] Backspace/Delete/方向键覆盖空结构: 空标题退化普通段落，空列表/枚举退化普通段落，空术语项在 term/description slot 间有可见退化路径，连续空段落可达且 caret 不消失。
- [x] 第一版 `=`, `-`, `+` Document structure intent: collapsed caret 在行首/空编辑位输入 marker 时自动生成可编译的 `= `、`- `、`+ ` source patch，caret 落在正文 slot；在已有 heading 正文 slot 继续输入 `=` 会升级为 `== `。这只是 source intent，空结构准确 caret 仍必须接 preview anchor。
- [ ] 输入 `== Title` 可形成二级标题或对应 Typst 标题结构，并通过真实 preview anchor 显示空标题 caret。
- [ ] 列表输入可用，例如 `- item`，并通过真实 preview anchor 显示空列表/枚举 caret。
- [ ] 术语列表输入可用，例如 `/ Term: description`；空 term/description 中间态必须有可见 caret，不污染 committed source。
- [ ] 加粗 `*strong*` 和斜体 `_emphasis_` 作为 Document text style run 直接编辑，不默认打开 lens；选区切换、继续编辑已有样式、Backspace/Delete、左右/上下移动都要有自然行为。
- [ ] 加粗/斜体样式 run 被 Backspace/Delete 清空时必须自然退化并清理 marker: 例如 `*AB|*` 连续 Backspace 删除到空后，不应留下污染 source 的 `**` 空加粗 run；应同步删除成对 marker 或退回普通 caret，并保持 Typst source 可编译。`_AB|_`、inline raw `` `AB|` `` 也要有同类空 run 清理规则。
- [ ] `_` / `-` 在 `snake_case`、`foo_bar`、`kebab-case`、`_name` 等 identifier/word 上下文中按普通字符处理，不误触发 emph 或 list。
- [ ] Inline raw `` `code` `` 可作为 raw text run 直接编辑，体验接近 strong/emph typing attribute；空 raw run、Backspace/Escape、再次输入 backtick 退出都不污染 committed source。
- [ ] Fenced raw/code block 可作为 Document code block surface 原位编辑正文: 支持多行 caret/selection、Tab/缩进、paste、Backspace/Delete、undo/redo 和 provider-backed remap。
- [ ] Code block language tag 用轻量浮动编辑框/chip 编辑，不能和正文 caret 混在一起；`C++` 等当前 Typst raw tag 语法不稳定的语言名要通过 `raw(lang: ...)` / `set raw(lang: ...)` 或 fixture 验证后的 source patch 处理。
- [ ] Codly/Zebraw 这类 `show raw` / package 装饰 code block 有真实 fixture: 能映射 raw text line/column 时原位编辑代码正文；不能稳定映射时显示 raw block selection 并按 Enter 打开 code block lens/Source。
- [ ] Mermaid-like code block 有真实 fixture: `show raw.where(block: true, lang: "mermaid")` 调 mmdr 或等价函数后，Document 显示图；点击图选中原 raw block，Enter 打开 Mermaid source lens/code block editor，实时预览走真实 Typst 编译。
- [ ] Escape 输入可用: `\#`、`\$`、`\*`、`\_`、`\@`、`\<` 等产生字面字符，不触发对应 lens 或 marker；Backspace 按用户感知删除。
- [ ] Link、label、reference、comment 的 Markup 入口分清: URL 默认普通文本，普通 `<` 默认字面输入，只有可附着对象/selection 上的 `<label>` 走轻量 chip/lens，`@` 走 reference lens，`//` / `/* */` 走 invisible strip 或 source lens。
- [ ] inline math 输入可用，例如 `$x$`。
- [x] Enter 创建新行，并让光标留在新行中继续输入。
- [x] Document-only 第一版方向键移动光标: 左右按 JS/source 字符 offset 移动，上下按 source line/column 移动，并清除旧 rendered positions 等待 provider remap；这还不是最终视觉行导航。
- [x] Backspace 行为可预测，英文和中文都按 JS source offset 删除前一个字符，不按 UTF-8 byte slice 删除。
- [x] Delete 行为可预测，英文和中文都按 JS source offset 删除后一个字符，不按 UTF-8 byte slice 删除。
- [x] paste 行为可预测，`text/plain` 插入或替换当前 source range，并保留换行。
- [x] 第一版 IME/composition commit 不丢字、不乱提交、不跳光标: composition 期间 keydown 不写入普通字符，compositionend 提交文本后 caret remap。
- [x] 第一版真实焦点通道: Document mode 点击可编辑文本后，焦点停在隐藏 input bridge 上，让系统输入法有真实 DOM text control 可以接收 composition；这只解决“没有输入承载控件/点击后失焦”的基础问题，不代表完整平台 IME 全路径完成。
- [ ] 真实平台 IME/composition 全路径继续验证并修复当前缺口: Document mode 必须能可靠用中文输入法输入中文；不能只靠 CDP 手造 composition、`compositionend.data` 或 input bridge value/input event 测试宣称 IME 可用，必须覆盖真实输入法的 composition start/update/preedit、候选确认/取消、回车/空格选词、Backspace 改候选和跨平台输入法差异。
- [x] 第一版 IME input bridge 已锚定到 provider-backed caret，CDP 验证 bridge 左边界贴近 caret center 且不再固定在左上角 1px 控件；真实系统候选窗位置仍要继续用 macOS/Windows/Linux 输入法实测。
- [x] 第一版中文 IME keydown 防污染: composing keydown 不写入普通字符，首个拼音字母不会通过 keydown 直接进入 canonical source；后续 stale pinyin input 有去重路径。
- [x] 第一版 composition preedit 可见反馈走真实 draft compile: preedit 写入 rollback-only document composition preview draft 并触发 Typst 渲染，确认后用最终中文替换原始 source range；preedit 不进入 committed workspace、source revision、undo history 或 Source/Split 用户源码。
- [ ] 真实系统 IME 的 preedit 下划线/候选窗、取消、Backspace 改候选、空格/回车选词和 focus/selection 恢复仍要实测；如果平台只在 native control 中显示 preedit，也不能退回假 overlay，而要保证 draft compile、native candidate 和 final commit 三者不冲突。
- [x] 第一版 Document draft 编译成功后才提交到主 workspace/history。
- [x] 第一版 Document draft 编译失败时保留上一版成功预览和 committed source revision/history，并显示底部轻量错误提示。
- [ ] 继续完善 draft 语义: Source/Split 草稿边界、更完整 source lens positioning/复杂块 fallback、局部错误展示和 pending draft 的 UI 表达。
- [x] 输入后 caret 先清除旧 rendered position，真实重编译成功后通过 Tinymist source offset -> rendered positions 重新映射。
- [x] 第一版 Source/Split 源码选区滚动可见: 切回 source editor 时会把当前 source range 滚入可见区域，长文档中英混排目标已真实截图验证。
- [ ] 输入后 selection、scroll 在所有路径下不乱跳；当前只完成 Source/Split 打开时 selected source range 可见，不代表完整双向滚动同步。
- [x] Document mode 第一版 Shift+Left/Right 扩选/缩选: 只覆盖已有 caret 的左右 source offset 选区，使用 provider-backed selection boxes 和 Source/Split 同步 range。
- [x] Document mode 第一版 Shift+Up/Down 扩选/缩选: 只覆盖已有 caret/selection 的 source line/column 移动，使用 provider-backed selection boxes 和 Source/Split 同步 range；还不是最终视觉行选择。
- [x] 删除第一版 provider element fallback: 当前 renderer 不再把 collapsed source offset 的 `element` position 自动转成 provider-backed selection ladder 结果；后续进入 `#rect(...)` 等无文本可见对象必须由 DocumentTarget 视觉导航、显式 click hit 或结构边界 probe 产生 selection，不能靠缺失 caret 后的自动兜底。
- [ ] Document mode `Cmd+Left/Right` / `Ctrl+Left/Right` 需要按语义边界移动 caret，`Shift+Cmd+Left/Right` / `Shift+Ctrl+Left/Right` 需要按同一边界扩选；中文、英文、数字、Typst identifier、中文标点和全角/半角 punctuation 都要用真实 source context/分词策略验证，不能只用 ASCII 正则。
- [x] Document mode 第一版 `Cmd+Left/Right` / `Ctrl+Left/Right` source-local 边界移动和 `Shift+Cmd/Ctrl+Left/Right` 边界扩选: 覆盖英文、连续 CJK、数字/identifier-like token、`test_name`、`foo-bar`、中文标点和空白跳过；真实 Electron/CDP 已验证 `English` 起点 `Cmd+Right` 到词尾，随后 `Shift+Cmd+Right` 扩选到 `Typst` 词尾。截图: `/tmp/tylina-document-primary-word-boundary.png`。这仍不是完整 Tinymist/Typst source context 或中文词典分词。
- [x] Document mode 第一版鼠标拖选 rendered 文本: 只覆盖同页同文件文本范围，pointermove 会给出第一版实时 provider-backed selection feedback，drag 结束后保留同一条 source-backed range；还不是跨页/跨文件完整 selection。
- [x] Document mode 第一版 Shift+Click 扩选: 只覆盖已有 source-backed caret/selection 后，在同页同文件文本上用 provider focus range 扩选；还不是跨页/跨文件或结构对象 Shift+Click。
- [x] Document mode 第一版双击文本选词: 只覆盖 provider-backed 文本 hit 后的 identifier-like run 和连续 CJK run；中文还不是词典分词，结构对象双击和三击未完成。
- [x] 复查并修正第一版 Split selection 双向实时同步: 右侧 Document preview 拖选后，左侧 Source editor 在失焦时通过 mirror highlight 显示同一 selected source range；左侧 Source editor 鼠标拖选时，右侧 Document preview 在 mouseup 前已经实时更新 provider-backed selection boxes。截图: `/tmp/tylina-split-selection-sync.png`。这仍不是完整 source editor surface、LSP 高亮或跨页/跨文件/结构对象 selection 完成。
- [ ] Document mode 仍必须支持真正视觉行 Shift+Up/Down、三击、跨页/跨文件拖选、拖动自动滚动、结构对象拖选/Shift+Click/double-click、中文词典分词和复杂结构里的更完整缩选；不能把 Source/Split source editor selection 同步冒充 Document selection 完成。
- [x] 第一版 undo/redo 围绕 source patch 工作，Document 输入和 Source mode 修改进入同一套 history。
- [ ] source lens、AI patch、完整 Source mode 事务分组后续都能纳入同一套 history，不另起 canonical model。
- [x] 连续普通 Document 文本输入会合并为一个 undo step；Enter、paste、Delete/Backspace 和移动光标后的输入不并入普通输入事务。
- [x] 真实渲染测试覆盖英文输入、中文输入和 provider-backed caret remap。
- [x] 真实渲染测试覆盖 Delete、paste 和 provider-backed caret remap。
- [x] 真实渲染测试覆盖单个 Document source patch 的 undo/redo 和 provider-backed caret remap。
- [x] 真实渲染测试覆盖连续普通输入事务合并后的 undo/redo 和 provider-backed caret remap。
- [x] 真实渲染测试覆盖第一版中文 composition commit 和 provider-backed caret remap。
- [x] 真实渲染测试覆盖第一版 Document draft/committed source: 编译失败不污染 committed workspace/history/source revision，旧 preview click-to-source 仍按 committed source 工作；中文+英文混合 composition 成功后 promote 并 remap caret。
- [x] 真实渲染测试覆盖 Source/Split 源码选区同步到 Document preview selection overlay，并确认普通 Document 点击会清除 selection overlay、恢复 provider-backed caret。
- [x] 真实渲染测试覆盖 Document selected source copy/cut: 中英文混排选区写入 `text/plain`，cut 后删除当前 source range、真实重编译成功并 remap caret。
- [x] 真实渲染测试覆盖 rendered shape click -> source range -> Document selection overlay: 点击矩形后 selection box 覆盖 shape，Source mode 同步选中完整 `#rect(width: 40pt, height: 20pt)`，同页中文英文文本正常渲染。截图: `/tmp/tylina-rect-complete-code-expression-range.png`、`/tmp/tylina-rect-complete-code-expression-source.png`。
- [x] 真实渲染测试覆盖 rendered block math click -> source range -> Document selection overlay: 点击 display equation 后 selection box 覆盖数学块，Source mode 同步选中 `x^2 + y^2 = z^2`。
- [x] 真实渲染测试覆盖 rendered figure body click -> source range -> Document selection overlay: 点击 figure 内部非文本主体后 selection box 覆盖 source-backed figure 内容，Source mode 同步选中整个 `figure(...)` 调用，同页中文英文文本正常渲染。截图: `/tmp/tylina-figure-source-range.png`。
- [x] 真实渲染测试覆盖跨源码行 source range -> Document selection overlay: Source mode 选中 `English line.\n第二行中文 mixed English` 后，Document preview 显示两个 provider-backed selection boxes。截图: `/tmp/tylina-cross-line-selection-boxes.png`。
- [ ] 真实渲染测试继续覆盖真实平台 IME/composition 全路径、Source/Split 草稿边界、更完整 source lens positioning/复杂块 fallback 和错误恢复。

## Phase 6: 选区和 source lens

- [x] 实现第一版 selected source range state，并让 Source/Split source editor selection 回写该 state。
- [x] 实现第一版文本 selection ladder candidates，并通过 provider/sidecar/TS/Electron 链路扩选到中英混排段落。
- [ ] 实现 selection ladder candidates。
- [ ] 单击、双击、扩选、缩选共用同一套选区逻辑；当前缩选第一版回退 provider-backed ladder 历史，复杂结构和可发现入口仍要补。
- [ ] 键盘扩选接入同一套逻辑，但不作为唯一入口。
- [ ] 每次扩选只扩大一层。
- [ ] 每次扩选都有可见范围变化。
- [ ] 默认不显示常驻 breadcrumb。
- [ ] 如需 selection label，只能短暂显示，且不能变成常驻 chrome。
- [x] 第一版复制、剪切、粘贴、删除作用于当前 main-file source range；copy/cut/paste 只处理 `text/plain`，不读 SVG/DOM 文本。
- [ ] 补富剪贴板和复杂选区语义；不要把第一版 plain text copy/cut 冒充完整剪贴板模型。
- [ ] 建立 Document target / active edit range / editing surface 三层状态: text caret、structure selection、fallback range、Document lens、Split/Source editor 都共享同一当前范围。
- [ ] Split mode 必须明确当前 active editing surface 是左侧 Source editor 还是右侧 Document preview/input bridge；点击右侧 Document 后，键盘、IME、paste、方向键和 selection intent 应归 Document surface，不能继续被左侧 source editor 默认 focus 吃掉；点击左侧 source editor 后才归 Source surface。
- [ ] Source mode 和 Split 左侧 source editor 必须保持自由源码编辑器语义: caret 移动、选择、输入、删除、paste、补全和暂时不可编译的中间态都按普通文本/代码编辑器处理；不会因为经过 `#rect(...)`、`#figure(...)`、`$x$`、`*strong*` 自动进入 Document structure selection 或 source lens。左侧 source selection/caret 同步到右侧 preview 只是尽力而为的可视反馈，失败时降级，不限制源码编辑。
- [ ] 点击和方向键移动到普通文本时显示 caret；普通文本 collapsed caret 下 Enter 是换行/新段落/列表续写，不打开 lens。
- [ ] 用真实 Typst 可编译的有效字符占位符锚点替代旧 caret fallback: 空标题、空列表项、空段落、连续回车和 marker 后空内容必须通过 source/draft 中可产生真实 span 的 placeholder 来定位 caret；用户输入后替换/清理 placeholder。禁止继续扩大相邻行、空白 range、SVG/DOM/debug span 或纯前端坐标猜测 fallback。
- [ ] 点击和方向键移动到 inline math、display math、table/figure 非文本结构、CeTZ/Fletcher、theorem body、包输出等结构对象时显示 selection 高亮，不显示假 caret。
- [ ] 实现结构 selection 与内部文本 caret 的方向键进出规则: `#rect()[text]`、`#rect(.., [text])`、`#figure(.., caption: [xxxx])` 等结构从外侧移动进入时先选中完整外层 expression；继续沿同方向移动时进入可定位内部文本的末尾/开头；穿过内部文本后回到外层 structure selection；再继续移动才从包含 `#` 的外层 range 边界离开。所有 selection 后续方向键都必须从 selection 自己的方向边界和可见子 target 出发，不能沿用进入 selection 前的旧 caret/focus。
- [x] 接入第一版 Document ArrowLeft/ArrowRight 结构边界选择: collapsed caret 或相邻 selection 从左右边界进入 `#rect(...)` 这类 code expression 时，先通过真实 provider selection ladder 选中包含 `#` 的完整 expression，跳过短 `#` / `#rect` 前缀候选；Source mode 仍保持普通源码编辑语义。Renderer 单测覆盖右边界、左边界和相邻 selection；真实 Electron/CDP 验证 `Before #rect(width: 28pt, height: 14pt) After` 中 ArrowRight/ArrowLeft 都选中完整 `#rect(width: 28pt, height: 14pt)` 并显示 rendered selection box。截图: `/tmp/tylina-arrow-right-rect-structure-selection.png`、`/tmp/tylina-arrow-left-rect-structure-selection.png`。
- [ ] 实现结构边界 Backspace/Delete 保护选择: 例如 `A #rect() B` 中 caret 在 `B` 前时，第一次 Backspace 只选中完整 `#rect()` structure range 并显示 selection，不直接删除；已有 structure selection 且 draft 编译/错误恢复可用时，再次 Backspace/Delete 才删除或退化该完整 active range。`#rect[<caret>ABC]`、`#rect()[<caret>ABC]`、`#rect(.., [<caret>ABC])`、`#figure(.., caption: [<caret>xxxx])` 这类含内部文本的结构，在内部 caret 位于文本开头时 Backspace 也应先提升到外层 structure selection，不能删除不可见/结构 marker 或污染 source。
- [x] 接入第一版 Document Backspace 结构边界保护选择: collapsed caret 前一个 source 字符是结构边界字符时，Document Backspace 先用真实 provider selection ladder 查找最小完整 `#...` code expression range，命中后只选中结构、不改 source；已有结构 selection 下再次 Backspace 才删除。Renderer 单测覆盖 `#rect[<caret>ABC]`、`#rect(...)<caret>` 和 `#rect[A<caret>BC]` 不误触发；真实 Electron/CDP 验证 `#rect[<caret>ABC]` 第一次 Backspace 选中完整 `#rect[ABC]` 且 source 不变，第二次 Backspace 删除结构。截图: `/tmp/tylina-backspace-rect-body-start-selects-structure.png`、`/tmp/tylina-backspace-rect-body-start-deletes-structure.png`。
- [x] 接入第一版 Document Delete 结构边界保护选择: collapsed caret 位于 `#rect(...)` 左边界时，Document Delete 会先 probe `#` 后的 provider selection ladder，选中包含 `#` 的完整 code expression，不先删除 `#`；已有结构 selection 下再次 Delete 才删除完整 active range。Renderer 单测覆盖 Delete 左边界、body end、普通文本中间不误触发，并防止 `#set ...` 这类前置 code expression 父范围被误选为当前 `#rect(...)`。真实 Electron/CDP 验证 `#set page(...)\nBefore #rect(...) After` 中从文本 caret ArrowRight 到 `#rect` 左边界后，第一下 Delete source 不变且选中完整 `#rect(width: 28pt, height: 14pt)`，第二下 Delete 才删除结构。截图: `/tmp/tylina-delete-rect-structure-selects-first.png`、`/tmp/tylina-delete-rect-structure-deletes-second.png`。
- [ ] 点击 table cell、figure caption、theorem/showybox/Touying body 内可定位普通文本时显示 text caret 并直接编辑；双击、selection ladder、非 Option 的扩选快捷键或点击非文本装饰区域才扩大到 cell/caption/body/container selection。
- [ ] Table/figure selection ladder 覆盖 cell/caption text -> cell/caption content -> row/column/body -> table/figure call；删除/copy/paste 按当前层级作用于 source range。
- [ ] 非折叠 Document selection 状态下裸 Enter 统一打开对应 selection lens，包括普通文本 selection 和结构 selection；Split/Source 仍要定位并浅高亮 source editor range，但右侧 Document surface 的 Enter 不能回退成换行替换选区。
- [ ] 把 source lens 从“选区按钮”扩展为 Document mode 上下文 lens: 自动 trigger lens 和 Enter-to-edit selection lens 共用 draft/commit/cancel/history 语义。
- [x] 第一版 Document mode 输入 `$` 时自动打开 inline math source lens，draft 初始化为 `$<caret>$`，不把未闭合 `$` 直接写入 committed source；当前仍使用旧 textarea lens UI，不代表最终 lens UI 完成。
- [x] 第一版 Document mode 输入 `#` 时自动打开 code/script source lens，draft 初始化为 `#<caret>`，不把未完成 code/script 直接写入 committed source；当前只完成 trigger 和局部错误边界，还没有 Tinymist completion/hover/diagnostics 或多行 code/script UX。
- [ ] Document mode 输入 `@` 时自动打开 reference/citation lens，draft 初始化为 `@<caret>`，复用 Tinymist label/citation completion、hover 和 diagnostics。
- [ ] Document mode `<label>` trigger lens 真实路径仍未完成: 旧单测只证明手造 provider-backed range 能创建 draft，不能证明真实 Document-only 点击/键盘定位到 heading 后输入 `<` 会打开 lens；后续必须复现并修正真实路径，再用 Electron/CDP 截图和 source unchanged/commit/cancel 证据验收。普通段落里的裸 `<` 仍应作为普通字符输入，不触发 lens。
- [ ] 完整 `<label>` chip/lens 语义: 只有可附着对象/selection/context 上的 `<label>` 走轻量 lens；普通文本和 heading 正文中间裸 `<` 不触发；`$ x + y $ <math>`、`#figure(... ) <fig>`、table/figure/theorem/showybox/Touying 等带 trailing label 的对象要作为整体 source-backed range 处理。
- [ ] `$` / `#` / `@` 自动 trigger lens 打开时保持触发前最后一次成功 preview；触发字符进入 lens-local draft，不让主 Document preview 进入坏编译状态。Label chip/lens 的 `<...>` draft 同理。
- [ ] 数学对象 range 覆盖 trailing label: `$ x + y $ <math>` 这类公式在 Document selection、Source/Split 高亮、copy/delete 和结构 lens 中作为公式加 label 的整体 source-backed object 处理，而不是只截取 `$ x + y $`。
- [ ] Inline math lens 可输入数学内容并实时渲染附近 preview；默认显示一行 `$...$` source，位于公式或 caret 上方，空间不足时翻转到最近不遮挡位置；不能切开 SVG 页面或遮挡当前公式/文字。
- [ ] Code/script trigger lens 从一行轻量 source 输入开始；输入扩展为多行 `set`、`show`、`let`、`import` 或函数调用时，再自然扩展为多行 lens。
- [ ] Lens UI 必须简洁、美观、克制: 不做 IDE 面板、属性检查器、大 modal、常驻标题栏、说明文字、重 toolbar 或文字按钮堆叠。
- [ ] 提前推进一版通用 lens UI 克制化纵向切片: 在现有真实 source lens draft/compile/commit/cancel 路径上重做视觉外观、单行自适应宽度、轻量边框/阴影、圆形 check/x icons、局部错误展示和不遮挡 active edit range；必须用真实窗口截图验证，不做脱离 provider 的静态 mock。
- [x] 接入第一版通用 source lens UI 克制化: SourceLensEditor 暴露 inline/block size，短 trigger lens 用单行自适应宽度 textarea，操作按钮改为 lens 旁边的圆形 check/x icons，textarea 禁止拖拽 resize；Renderer layout 测试固定 icon-only 圆形 actions 和 compact sizing。真实 Electron/CDP 已验证 `$` 自动 inline lens 仍走真实 draft 路径，显示 `$$`、rows=1、圆形 check/x、textarea resize=none，且 lens rect 不与当前 provider-backed selection box 重叠；截图 `/tmp/tylina-source-lens-compact-inline.png`。这只证明自动 trigger lens 的第一版 UI，不代表 selection lens 入口、drag reposition、rendered preview 双向同步或完整 finish 全路径完成。
- [ ] Lens 旁只显示两个克制的小圆形浮动 icon: check 确认、x 取消；通常悬浮在 lens 右侧，空间不足可翻转，但必须贴近 lens 且不成为独立工具栏。
- [ ] Enter 或 check icon 确认；只有最新 draft 真实编译成功时才能提交 source patch。编译失败时 check 不可用或点击无效，Enter 不提交，只显示 lens-local error。
- [ ] Escape 或 x icon 取消，恢复打开 lens 前的 source、preview、selection/caret 和 history，并把焦点恢复到 lens 打开前的正确 editing surface；Document-only 里取消后 input bridge/Document surface 必须能继续接收 Left/Right/Up/Down、Backspace、输入和 IME，不能卡成失焦状态。
- [x] 接入第一版 source lens Esc 后 Document refocus: lens 取消/提交后通过显式 focus return request 让 PreviewPane 把焦点还给 document input bridge，避免 Esc 后 activeElement 掉到已卸载的 lens textarea/body。真实 Electron/CDP 验证 Split 右侧 Document surface 打开 selection lens 后按 Esc，lens 消失且 `document-input-bridge` 重新成为 activeElement，随后方向键仍由 bridge 接收。截图: `/tmp/tylina-source-lens-esc-refocus-document.png`。这只证明焦点恢复；selection lens anchor 恢复见下一条，trigger lens caret 和复杂结构 target 仍需补验。
- [x] 接入第一版 source lens Esc 后 selection anchor 恢复: selection lens 取消或未修改提交时，先恢复打开 lens 前的 `selectedSourceRange`，再恢复对应 rendered selection boxes，避免异步 source mapping 用折叠状态覆盖高亮。真实 Electron/CDP 验证 Split 中选中 `source` 打开 lens 后按 Esc，0/25/100/300/900ms 均保持同一 selection box，`document-input-bridge` 为 activeElement，lens 消失后 `{}` button 仍可继续打开。截图: `/tmp/tylina-source-lens-esc-restores-selection.png`。
- [ ] Focus 离开 lens、鼠标点击其它位置或输入焦点移出 lens 时执行 finish: 最新 draft 编译成功就确认，最新 draft 编译失败就像 Escape 一样取消，允许用户离开失败 lens。
- [ ] Lens finish 不能用旧成功 preview 提交当前 pending 或失败 draft；pending 时必须等待当前 draft 结果或保持 pending。
- [ ] Inline math lens 的 source caret/selection 与 rendered preview caret/selection 通过 provider/draft mapping 双向同步；点击或拖选 rendered math preview 能回到 lens 内 source offset/range。
- [ ] Lens 定位必须避开当前 active edit range；不能遮挡正在编辑的文字、公式、图形或块。
- [ ] Lens 宽度按内容和上下文自适应；短内容保持短而轻，超过最大宽度或可用空间时才折行或内部滚动。
- [ ] 多行 lens 按内容行数自适应高度，超过最大行数后才显示内部滚动条。
- [ ] Lens 可以被用户临时拖动避开内容；拖动只影响当前 editing session，不进入 source/history。
- [ ] 小范围 source lens 可编辑数字、颜色、短字符串、inline math、函数参数；其中 inline math 优先走自动 lens，而不是只靠选区按钮。
- [ ] 中等范围 source lens 可编辑 display math、table cell/caption、短 table/figure、theorem body、较小 CeTZ/Fletcher 调用；Theorion theorem body 已有真实窗口中英 source lens 实时预览和提交回写验证，其它中等块还未完成。
- [ ] 中等范围 source lens 可编辑被 show rule/package 转换后的 raw/code block，例如 Mermaid/mmdr rendered diagram、无法稳定原位编辑的 Codly/Zebraw code block。
- [ ] 大范围复杂结构引导到 Source/Split 或简化 source panel，不强塞进浮层。
- [x] 第一版 source lens 打开时保留当前渲染选区高亮。
- [x] source lens 输入时生成临时 preview patch；成功预览不会写 undo history。
- [x] source lens 输入 debounce 编译和渲染；真实 Electron/CDP 快速输入 `English debounce 中文` 时只出现 1 次 `compiling` 事件和 1 次 renderGeneration 前进。
- [x] source lens 实时预览成功时更新 SVG。
- [x] source lens 编译失败时保留上一版成功预览，并在 lens 内显示局部错误，不显示全局错误 banner。
- [x] 第一版 source lens 提交后写入 undo history，真实窗口验证 Document undo 可恢复提交前 source。
- [x] 第一版 source lens 状态模型支持 workspace 中的 imported file: preview draft、compile workspace、commit 和 undo 都按 source range 所属 file path 工作，不把 imported file patch 写到 main file。
- [x] 第一版 source lens Escape 取消未提交编辑，不改 source。
- [x] 第一版 source lens 边缘定位会根据 selection box 左右/上下翻转，避免靠右下选区打开后溢出页面；真实窗口 fixture 同时包含中文和英文。截图: `/tmp/tylina-source-lens-edge-positioning-zh-en.png`。
- [ ] 明确不做 document-flow embedded lens，也不切开同一页 SVG 插入 lens。
- [x] 真实 Electron/CDP 验证 source lens 实时预览、局部错误、提交和 undo；fixture 同时包含中文和英文。
- [ ] 复查 selection lens 按钮入口: Source/Split selection 已经映射出 rendered selection boxes 后，点击轻量 lens button 必须稳定打开 SourceLensEditor；真实窗口脚本已暴露一次未打开的路径，后续需要单独调试事件/active range/source text guard，而不能用自动 trigger lens 截图冒充 selection lens 完成。
- [ ] Playwright/真实窗口继续覆盖点击、扩选、复制、删除、undo、更完整 source lens positioning 和错误恢复。

## Phase 7: Workspace、多文件、资源和包

- [ ] 尽早实现基础 project/workspace UX，作为 Monaco/Tinymist LSP 的前置切片: 同时支持新建未保存文档的 untitled virtual workspace 和打开/创建项目目录的真实 workspace；记录 workspace root、选择/切换 main file、显示轻量文件树、跟踪真实 file URI，并把初始加载/打开项目/provider ready/first render pending 都纳入明确进度状态。
- [ ] 支持 Typora-like untitled 文档入口: 未保存实体文件时仍能真实编译、渲染、编辑、undo/redo、source mapping、source lens 和后续 Monaco/Tinymist LSP；保存时从 virtual URI/root 迁移到真实 file URI/root，selection/caret/history 不应丢失。
- [ ] 支持 workspace root，不能长期只用 `/untitled` 假 root 作为产品路径。
- [ ] 支持可切换 main file，包含打开项目后选择入口、切换入口、保存和最近文件/项目状态；workspace 内不只有一个固定 main，文件树中双击任意 `.typ` 应能把它设为当前 main file 并触发真实编译/预览/source mapping 更新。
- [x] 支持第一版 `#import` 后端编译和 source mapping；已验证 main file import `dep.typ` 后，`dep.typ` 的 source offset 能映射到 rendered position，反向 hit 回到 `dep.typ` source range。
- [x] 支持第一版 imported file source lens 状态和编译触发: non-main file draft 会进入 compile workspace 并改变 compile request key；提交/undo 作用于 imported file path。
- [x] 支持第一版 imported file Source/Split fallback 状态: source pane 跟随 selected source range file path，编辑/undo 作用于 imported file，不改写 main file。
- [x] 支持第一版 `#include` 后端编译和 source mapping；已验证 main file include `chapter.typ` 后，`chapter.typ` 的 source offset 能映射到 rendered position，反向 hit 回到 `chapter.typ` source range，serve session 更新 included memory file 后下一次编译会更新页数。
- [x] 支持第一版内存 SVG image resource 编译: TS client 和 Rust sidecar 会传递 base64 resource bytes，真实 `#image("asset.svg")` 能编译。
- [x] 支持第一版内存 SVG image resource source mapping 回归: 中英混排文档里的 image source range 能映射到 rendered selection box，image hit 能回到完整 image 调用。
- [ ] 支持完整图片文件 UX，包括打开项目、资源发现、保存/更新、删除和真实窗口验证。
- [x] 支持第一版内存 text/CSV data resource 编译和更新: `read("data.txt")`、`csv("items.csv", row-type: dictionary)` 会读取 workspace resource bytes，serve session 更新 CSV 后下一次编译页数会变化。
- [ ] 支持完整数据文件 UX，包括打开项目、资源发现、保存/更新、删除、JSON/YAML/TOML 等格式和真实窗口验证。
- [ ] 支持字体策略。
- [x] 支持第一版默认 system `@preview` package cache: sidecar world 保持 workspace/source/resource 为内存 truth，workspace root 内缺失文件不会回落到磁盘；package root 通过 Tinymist `HttpRegistry`/system cache 解析。已用缓存中的 `@preview/showybox:2.0.4` 验证 package 输出能编译、body source offset 能映射到 rendered position，body range 能生成 provider-backed selection boxes。
- [ ] 支持完整 package cache UX，包括 package path/cache path 配置、离线/下载错误提示、持久化、packaged sidecar 路径和真实窗口验证。
- [x] 参考 Tinymist memory files 语义同步多文件草稿的第一步: serve session 把每次请求的 workspace.files 视作完整内存文件集合，并移除缺失文件。
- [ ] 继续评估 `syncMemoryFiles`、`updateMemoryFiles`、`removeMemoryFiles` 对 Tylina UI/IPC 的完整映射。
- [ ] 从 `local/github/compiled-typst/generated/native` 选择最小原生语法 fixture。
- [x] 从 `local/github/compiled-typst/generated/theorems` 和缓存 `@preview/theorion:0.4.0` 参考并压缩出最小 theorem fixture: `#theorem(title: "中文 English theorem title")[中文 theorem body with English text.]`，覆盖 theorem body source offset、selection boxes 和 body -> theorem call/block selection ladder。
- [x] 从 `local/github/compiled-typst/generated/touying` 和缓存 `@preview/touying:0.7.3` 参考并压缩出最小 Touying fixture: `simple-theme` heading-based slides，覆盖两张 slide 的中英混合正文 source offset -> 不同 pageIndex、selection boxes、provider reverse mapping，并修正 first slide body range 不应混入 title page 或其它 slide boxes。
- [x] 从 `local/github/compiled-typst/generated/cetz` 参考并压缩出 CeTZ fixture: `@preview/cetz:0.4.2` 的 `canvas/content` 中英混合 label，覆盖 package 输出里的 source offset、click reverse 和 selection boxes。
- [x] 从 `local/github/compiled-typst/generated/cetz-plot` 和缓存 `@preview/cetz-plot:0.1.3` 参考并压缩出最小 cetz-plot fixture: `plot.plot` + `plot.add` legend 中英混合 label，覆盖 source offset、selection boxes 和 provider reverse mapping。
- [x] 从 `local/github/compiled-typst/generated/lilaq` 和缓存 `@preview/lilaq:0.6.0` 参考并压缩出最小 Lilaq fixture: `lq.diagram` + `lq.plot` legend 中英混合 label，覆盖 source offset、selection boxes 和 provider reverse mapping。
- [x] 从 `local/github/compiled-typst/generated/fletcher` 参考并压缩出 Fletcher fixture: `@preview/fletcher:0.5.8` 的 `diagram/node/edge` 中英混合节点，覆盖 source offset、click reverse 和 selection boxes；selection boxes 需要在精确 glyph range 缺失时沿 selection ladder 回退到可渲染父范围。
- [x] 记录已加入的 showybox、CeTZ、cetz-plot、Lilaq、Fletcher、Theorion、Touying fixture 覆盖的真实 UX 场景。
- [ ] 参考 modern-nju-thesis 做一个精简真实模板 fixture 候选: 保留 `@preview/modern-nju-thesis` import、`documentclass` 解构、`#show: doc/preface/mainmatter/appendix`、cover/abstract/outline、twoside `pagebreak`、inline/display math、table/figure 结构；移除图片、bib、字体安装等外部依赖，避免 fixture 依赖 FangZheng 字体、`ref.bib` 或 `images/nju-emblem.svg`。
- [ ] 不整批复制大语料入库。
- [x] 第一版 package 输出源码定位: `@preview/showybox:2.0.4` 的中英混合 body 文本能定位 rendered position，body source range 能显示 selection boxes；当前只证明 showybox 小 fixture 的后端 source mapping，不代表 CeTZ/Fletcher/Touying 全部 source lens UX 完成。
- [ ] 包输出继续能打开合理 source lens 或 Source/Split；CeTZ/Fletcher 已有真实桌面 source lens UI 验证，cetz-plot 和 Lilaq 已用真实桌面 source lens 验证中英 legend label 的实时预览和提交回写，Theorion 已用真实桌面 source lens 验证中英 theorem body 的实时预览和提交回写，Touying 已用真实桌面 source lens 验证中英 slide body 的实时预览和提交回写；其它包结构和复杂块仍未完成。

## Phase 8: 第三方包通用体验

- [ ] 重新定义包输出 Level 0-3 的验收标准: Level 0/1/2/3 分别需要哪些 provider 测试、sidecar/TS 测试、真实窗口截图、source lens commit/undo 和 Source/Split fallback 证据，必须写清楚；一个 label/body fixture 不能代表整个包完成。
- [x] 已有 package 后端证据: showybox、CeTZ、cetz-plot、Lilaq、Fletcher、Theorion、Touying 的最小中英混合 fixture 可以真实编译，并覆盖部分 rendered position、selection boxes、reverse hit、selection ladder 或 pageIndex 隔离。
- [x] 已有 package source lens 纵向切片证据: CeTZ/Fletcher label 可打开 source lens；cetz-plot/Lilaq legend label、Theorion theorem body、Touying first slide body 已验证 source lens live preview 和提交回写。它们只是当前机制可行性证据，不代表 Level 3 包体验完成。
- [ ] 重新研究 CeTZ 的完整体验: canvas/content 普通文本是否可直接编辑、draw call/shape/coordinate/label 如何作为 selection ladder 层级、何时进入 lens/Source/Split、多行 lens 是否遮挡画布、commit/undo/错误恢复如何验收。
- [ ] 重新研究 cetz-plot 的完整体验: legend label、axis label、plot.add 参数、style/color/mark/数据点分别如何定位、选择、lens 编辑和 fallback；当前 legend label 切片不能代表 plot 参数专用 UX 完成。
- [ ] 重新研究 Lilaq 的完整体验: diagram/plot title、axis label、legend label、series 参数和图形装饰如何区分可编辑文本、结构参数和 fallback。
- [ ] 重新研究 Fletcher 的完整体验: node label、edge label、node/edge 参数、diagram 参数和较大 diagram 的 Source/Split fallback；当前 node label source lens 只能算证据。
- [ ] 重新研究 theorem/theorion/showybox 的完整体验: body 内普通文本优先直接 text caret，title/参数/body/container 通过 selection ladder 区分，复杂 block 进入 lens 或 Source/Split。
- [ ] 重新研究 Touying 的完整体验: slide body、title slide、theme config、subslide、pause、only、uncover、slide navigator 和 page/slide 定位如何进入统一 Document target / active edit range / editing surface。
- [ ] Touying 小样例能切换当前 slide/page。
- [ ] Touying slide navigator 是按需 UI，不破坏默认 Document mode 清爽界面。
- [ ] Touying slide 内容点击后能定位源码并打开合理 source lens 或 Source/Split；当前只有 first slide body 的 source lens 纵向切片证据，不代表 slide navigator、subslide 或复杂 theme/title 配置完成。
- [ ] Touying title slide、theme config、slide block 等复杂结构优先进入 Source/Split 或 source lens。
- [ ] 记录 subslide、pause、only、uncover 等细粒度状态的后续处理缺口。
- [ ] 每个进入 Level 3 的 package fixture 都必须至少覆盖: compile/render、click target、selection/outline、selection ladder 或 fallback、source lens/Source edit、live preview、commit、undo、错误恢复、真实窗口截图；只覆盖其中一部分时只能记录为证据。
- [ ] package 输出中的普通文本、结构参数、装饰图元和不可编辑输出必须分清；不能把所有 package 输出默认整块 lens，也不能在无法定位的图形上画假 caret。
- [ ] 不为每个包做专用基础编辑器。

## Phase 9: 完整 Source/Split 模式

- [ ] Source mode 具备可靠编辑体验。
- [ ] Split mode 同步 selection。
- [ ] Split mode 同步 scroll。
- [ ] Split mode 同步 errors。
- [x] 接入第一版 Split mode 左右分隔线拖拽: Source editor 与 Document preview 之间有可拖拽、可键盘调整的 separator，宽度 ratio 存入 `localStorage` view preference；拖拽只更新 split view state，不切换 Document/Source active editing surface，也不写入 Typst source/history。真实 Electron/CDP 已验证 Source 宽度从 440px 调到 650px、Document preview 仍可见、ratio 持久化为 `0.6200`，截图: `/tmp/tylina-split-resizer-dragged.png`。这还不是完整 Split scroll sync 或 active range decoration。
- [ ] 设计并实现 Typora-like workspace 侧栏: 默认可收起、低打扰，不是 IDE explorer 常驻主界面；支持当前 untitled workspace、打开/创建真实 workspace/project、每个 workspace 下的轻量文件树、双击 `.typ` 切换当前 main file、资源/依赖可见但不抢 Document 默认体验。
- [ ] Workspace UI 必须对齐 Monaco/Tinymist model，而不是只做视觉文件树: workspace root、main file、file URI、memory files/resources、package cache/source revision 和 diagnostics 归属都要能被 Source editor、Document provider、lens 和 Invisible strip 复用。
- [x] 接入第一版 workspace sidebar 纯模型: 从真实 `WorkspaceState` 派生 untitled/project workspace 列表、main file、active file、文件树条目和 resource 条目；`setWorkspaceMainFile` 可以切换 `.typ` main file 且不伪造 source revision。这只是 UI/LSP 前置状态模型，不代表 workspace 侧栏 UI 完成。
- [x] 接入第一版 workspace sidebar UI/main-file switch 纵向切片: App 左侧有可收起低打扰 workspace sidebar，显示当前 untitled workspace、`.typ` 文件和 resources；双击 `.typ` 文件会通过 editor state 切换当前 main file，非 `.typ`/resource 不会被当作 main file；Document-only 和 Split 右侧 Document surface 仍复用同一编辑逻辑，Source-only 不再作为用户模式入口。真实 Electron/CDP 已验证 Document/Split 布局没有明显遮挡，截图: `/tmp/tylina-workspace-sidebar-document-latest.png`、`/tmp/tylina-workspace-sidebar-split-latest.png`。这仍不是完整 workspace UX: 打开/创建项目、真实文件树扫描、保存/未保存恢复、资源/字体/package cache、diagnostics 归属和多文件真实窗口操作还没有完成。
- [ ] 从 Document mode 进入 Source/Split 时定位当前 source range。
- [ ] 从 Source/Split 返回 Document mode 时保持上下文。
- [ ] 长块编辑路径可用。
- [ ] 复杂宏编辑路径可用。
- [ ] 编译错误排查路径可用。
- [ ] 评估接入 Tinymist LSP 或 Tinymist-style provider 的语言功能。
- [x] 接入第一版 Source editor model 边界: Source pane state 暴露 `SourceEditorDocument`，包含 file path、Typst language id、workspace-backed URI、version 和当前 pane text；新增纯函数覆盖 untitled URI、UTF-16 LSP position/range、中文/emoji offset、lens-local selection 到 workspace source selection 的映射。这只是 Monaco/LSP 接入前置模型，不代表 Monaco UI 或 Tinymist LSP 已完成。
- [x] 拆出第一版 SourcePane UI adapter: `source-pane-ui.tsx` 只保留 SourcePane shell 和 source document identity attrs，具体编辑表面由独立 adapter 接管，避免继续把 source editor、selection mirror 和后续 LSP 都堆在 `App.tsx`。
- [x] 接入第一版 Monaco SourcePane surface: Source/Split 左侧不再渲染裸 textarea/mirror DOM，而是用 Monaco model/editor 承接 source text、workspace-backed URI、Typst language id、content change、selection/caret change 和 selected range reveal；外部 App selection/source 同步回 Monaco 时不会反向污染 selected source range。这只是源码编辑表面 spike，不代表 Tinymist LSP、diagnostics、completion、active range decoration、workspace 侧栏或 lens 复用已完成。
- [x] 接入第一版 Source editor language-service bridge 纯模型: 从 `WorkspaceState` 生成 untitled/project root URI、workspace folder、main file URI、memory files 和 resources，并从 `SourceEditorDocument` 生成标准 LSP `textDocument/didOpen` / `didChange` / `didClose` 通知；增量 change、completion/hover position request 和 diagnostics range mapping 覆盖中文/emoji UTF-16 range，重复或 stale version 不发送假 change，关闭文档会清掉该 URI diagnostics。这只是 Monaco/Tinymist LSP transport 的输入模型，不代表 Tinymist LSP 进程、Monaco markers、completion 或 hover UI 已完成。
- [x] 接入第一版 main 侧 Tinymist LSP stdio transport 底座: 按标准 LSP `Content-Length` JSON-RPC framing 与 `tinymist lsp` 风格进程通信，支持 request/notification、server notification、pending request 清理和 UTF-8 中文消息长度；默认 dev 参数指向 `local/tinymist/Cargo.toml`。这只是进程/协议底座，本身不代表 initialize/workspace lifecycle、Monaco markers、completion 或 hover UI。
- [x] 优化 dev Tinymist LSP 启动策略: 默认先用 `TYLINA_TINYMIST_LSP_COMMAND`，再用已构建的 `local/tinymist/target/debug/tinymist`，最后才回退 `cargo run`。这只减少真实 LSP smoke 和开发时的冷启动成本，不代表真实 Tinymist language features 已验收。
- [x] 接入第一版 Source editor LSP Electron IPC/preload 边界: renderer 可通过 preload bridge 发送 LSP request/notification 并接收 server notification；main 侧负责转发 Tinymist stdio notification 并按窗口生命周期清理；只订阅 notification 不启动 LSP 进程，第一次 renderer request/notification 才懒创建 transport。这只是 transport 接线，还没有让 renderer client 执行真实 LSP lifecycle，也没有接入 Monaco markers/completion/hover。
- [x] 接入第一版 renderer Source editor LSP IPC transport/session: 基于 preload bridge 创建 renderer transport/session，Source/Split 进入 source editor surface 时才 sync source editor documents，先走标准 initialize/initialized，再发送 didOpen/didChange/didClose；publishDiagnostics server notification 会进入 client diagnostics state 并转换为 source markers。这只是 renderer lifecycle 纵向切片，还没有完整 resources/package cache 的 Tinymist 初始化协议。
- [x] 接入第一版 workspace Typst memory files LSP sync: session 会把当前 active source document 放在首位同步，并同步 workspace 里的其他 `.typ` files；离开 Source/Split 回到 Document mode 时关闭全部已同步 workspace documents。这样真实 Tinymist 至少能看到 imported Typst source 的内存内容；资源和 package cache lifecycle 仍待实现。
- [x] 接入第一版 Tinymist server request/configuration 响应: stdio transport 支持 Tinymist server-to-client request/response，main service 对 `workspace/configuration` 返回已确认的 Tinymist client config，renderer initialize 声明 `workspace.configuration` 并传入同一组 `initializationOptions`。这只是补齐真实 Tinymist 握手所需的基础配置通路，不代表 workspace memory files/resources/package cache lifecycle 或真实 language feature 质量已完成。
- [x] 接入第一版真实 Tinymist LSP smoke: `pnpm test:lsp-smoke` 会启动真实 `tinymist lsp`，open main/imported `.typ` memory documents，验证 imported symbol completion/hover、definition 跳转到 imported file、references 返回 main/imported file URI、documentSymbol 返回 main/imported file symbols、真实 codeAction request 响应、真实 `textDocument/semanticTokens/full` token data，并验证真实 diagnostics 发布/清空生命周期；本机已用 `local/tinymist/target/debug/tinymist` 跑通。后续继续扩展 diagnostic hover、definition/references/documentSymbol/codeAction 质量、语义高亮主题质量、resources/package cache 和 Monaco UI 验收。
- [x] 接入第一版 Monaco diagnostics markers: Source/Split 当前 source document 的 diagnostics source markers 会写入对应 Monaco model 的 marker owner，按 URI 过滤并在 model dispose/隐藏时清理；没有错误时不显示常驻 diagnostics/status 面板。这只是 markers 纵向切片，不代表 diagnostic hover、code action、completion、hover 或 semantic tokens 完成。
- [x] 接入第一版 Monaco completion/hover provider bridge: Monaco provider 复用 renderer session client，对已同步/open 的当前 model 请求 `textDocument/completion` 和 `textDocument/hover`，并把 LSP response 转为 Monaco suggestions/hover；没有 session、URI 不匹配、document 未 open 或 request 失败时返回空结果，不造假。
- [x] 接入第一版 Monaco definition provider bridge: initialize 声明 `textDocument.definition.linkSupport`；Monaco provider 只在当前 URI 匹配且 LSP session 已 open 时请求 `textDocument/definition`，把 LSP `LocationLink` / `Location` 转成 Monaco definition links，缺 session、未 open、request 失败或 response 非法时返回空，不造假跳转目标。这不代表 references、rename、workspace outline UI、跨 workspace 导航质量或完整 source/document 双向定位完成。
- [x] 接入第一版 Monaco references provider bridge: initialize 声明 `textDocument.references.dynamicRegistration: false`；Monaco provider 只在当前 URI 匹配且 LSP session 已 open 时请求 `textDocument/references`，把 LSP `Location[]` 转成 Monaco locations，缺 session、未 open、request 失败或 response 非法时返回空，不造假引用结果。这不代表 rename、workspace outline UI、workspace-wide reference 质量或完整 source/document 双向定位完成。
- [x] 接入第一版 Monaco code action provider bridge: initialize 声明 `textDocument.codeAction` capability；Monaco provider 只在当前 URI 匹配且 LSP session 已 open 时请求 `textDocument/codeAction`，把当前 source range 和已发布 diagnostics 转成 LSP params；response 只映射 LSP command 和 `WorkspaceEdit.changes` text edits 到 Monaco action，缺 session、未 open、request 失败或 unsupported edit 时返回空，不造假 quick fix。这不代表复杂 `documentChanges`、跨文件 edit、rename/resource edit、真实 Tinymist quick fix 质量或 diagnostic hover 已完成。
- [x] 接入第一版 Monaco semantic tokens provider bridge: initialize 声明 Tinymist legend 顺序、`dynamicRegistration: false` 和 full request；Monaco provider 只在当前 URI 匹配且 LSP session 已 open 时请求 `textDocument/semanticTokens/full`，把真实 LSP token data 转成 Monaco `Uint32Array`，缺 session、未 open、request 失败或 response 非法时返回空，不造假语义高亮。这不代表主题配色质量、range/delta tokens、动态注册或真实复杂项目语义高亮验收完成。
- [x] 接入第一版 Monaco document symbols provider bridge: initialize 声明 `textDocument.documentSymbol` hierarchical support；Monaco provider 只在当前 URI 匹配且 LSP session 已 open 时请求 `textDocument/documentSymbol`，把嵌套 LSP `DocumentSymbol[]` 转成 Monaco document symbols，缺 session、未 open、request 失败或 response 非法时返回空，不造假 outline。这不代表 workspace outline UI、跨 workspace symbols、symbol quality 或 source/document 双向导航质量完成。
- [x] 接入第一版 Monaco active range decoration 和 collapsed mirror caret: 当 Source/Split 左侧 source editor 失焦、右侧 Document 或其它 surface 持有 provider-backed source range 时，Monaco 用浅色 decoration 高亮非折叠 source range/line；collapsed source range 显示非交互 mirror caret；左侧获得焦点后清除 decoration，保留 Monaco 原生 caret/selection/IME 语义。真实 Electron/CDP 已验证点击右侧蓝色 `#rect(fill: blue)[test]` 结构对象后，左侧第 18 行出现 active range decoration，截图: `/tmp/tylina-monaco-active-range-decoration.png`；点击右侧普通文本后左侧出现 mirror caret，Source 获焦后清除，截图: `/tmp/tylina-monaco-inactive-caret-decoration.png`。这还不是完整失焦 mirror selection、source/document 双向 scroll sync 或 active edit range decoration 全矩阵。
- [ ] 补完 Monaco source editor spike: 在第一版 Monaco surface、workspace sidebar/main-file switch、Split resizer、active range decoration、collapsed mirror caret、definition/references/document symbols/code action/semantic tokens provider 切片上继续实现 source/document 双向滚动同步、失焦 mirror selection 的视觉等价、真实 IME/caret/selection 矩阵、diagnostic hover、真实 Tinymist completion/hover/definition/references/documentSymbol/codeAction 质量、语义高亮主题质量、workspace file/model lifecycle 和真实窗口验收；Source editor 获得焦点时继续保持普通源码编辑器语义。
- [ ] 做 Tinymist LSP bridge spike: 基于已完成的 language-service bridge 模型、main stdio transport、IPC/preload 边界、renderer session、Monaco diagnostics markers 和 completion/hover/definition/references/documentSymbol/codeAction/semanticTokens provider bridge 继续接入真实 language features，先覆盖真实项目的 main file 与 imported file URI/model 生命周期、memory files/resources、source revision、UTF-16/UTF-8 offset 转换和真实 completion/hover/definition/references/documentSymbol 质量；再扩展 rename、formatting、selection range、codeAction 复杂 edit 和 semantic tokens 质量验收。
- [ ] 核对 `local/typesetter` 的 source editor 职责边界: completion、hover、diagnostic hover/underline、formatting、search、快捷键、byte offset 转换和 preview jump/stale render 防护；只学习边界，不复用 GTK/sourceview UI。
- [ ] 核对 `local/monaco-editor/monaco-lsp-client` 的风险: 它是 alpha 参考，若直接依赖必须先验证 Electron transport、dispose、large document 性能、多 model 同步和 diagnostics 清理；否则自己实现更小的 Tinymist LSP client adapter。
- [ ] 把 Source/Split 的第一版 Monaco surface 推进到可承接 active edit range 的 source editor surface，并验证浅高亮、滚动可见、selection/caret 双向同步；第一版失焦 active range decoration 已有，后续还要补完整跨文件/跨页/结构对象矩阵和 scroll sync。
- [ ] 接入 Source/Split 最小 LSP 能力: diagnostics markers、completion/hover/definition/references/codeAction provider bridge 和 semantic tokens provider bridge 已有第一版；继续补真实 Tinymist completion/hover/definition/references/codeAction 质量验收、diagnostic hover 和语义高亮主题质量；无错误时不显示常驻 diagnostics/status。
- [ ] 让 lens 复用同一 source editor/LSP bridge；lens-local offset 必须能映射回 workspace file path/source offset 后再请求 completion/hover/diagnostics。
- [ ] 没有错误时不显示常驻 diagnostics/status。
- [ ] 错误定位不自动抢走用户编辑上下文。
- [ ] 设计并实现 Invisible Parts Mode: Option/Alt 单击切换显示/隐藏 invisible parts，Option/Alt 快速双击作为 Document/Source/Split 切换的 power gesture，同时保留可点击 UI 入口。
- [x] Selection ladder 扩选快捷键不再占用 Option/Alt；当前使用 Primary+Shift+ArrowUp 扩到下一层。
- [x] Selection ladder 第一版缩选快捷键不占用 Option/Alt；当前使用 Primary+Shift+ArrowDown 回到上一层 provider-backed ladder 历史。
- [ ] Selection ladder 仍需要鼠标/菜单可发现入口；不能只有键盘入口。
- [ ] Provider 能根据 visible rendered source ranges 的 source order 计算 invisible source gaps，并归属到 document/page prefix code area、page-between code area、document suffix/global code area，或页内 invisible affordance/lens target；页内局部脚本不能被错误搬到页面之间。
- [ ] Document 方向键/删除键必须能进入 invisible target: Left/Right/Up/Down 或 Backspace/Delete 从 visible text/structure 边界遇到 `#set`、`#show`、`#let`、`#import`、comment、metadata、`#pagebreak(...)` 等 invisible segment 时，不画假 caret、不静默跳过删除，而是打开对应 page-between source strip 或页内 source lens-like editor。
- [ ] 第一页前没有 invisible prefix 时，也显示可编辑空 prefix strip，用于写入 `set` / `show` / `let` 等前置脚本。
- [ ] `#pagebreak(...)` 等分页相关 invisible segment 优先显示在两页之间的 page-between code area。
- [ ] 页间 invisible segment 使用 page-between source strip，例如 `#pagebreak(...)` 显示在相关两页之间；document/page 开头的 invisible prefix 使用页面开头的 prefix source strip；文档末尾 invisible source 使用 suffix/global strip；页内 invisible segment 在 Option/Alt 展开时使用不遮挡内容的半透明 affordance/chip/区域，例如 `Some text\n#set text(red)\nSome text` 中的 `#set text(red)` 先显示入口，点击后进入对应 source lens-like editor。
- [ ] Invisible strip / 页内 invisible lens-like editor 复用 source lens finish 规则: 内部方向键先移动 source caret/selection，Left/Right/Up/Down 到边界后继续向外移动或失焦时关闭；最新 draft 编译成功则确认，编译失败则按 Escape 取消，pending 时不能用旧成功结果误提交。
- [ ] Option/Alt 展开时一次性显示当前视图相关的所有 invisible parts: document/page prefix source strip、page-between source strip、document suffix/global scripts 直接显示为 code area；页内局部 invisible source 显示半透明 affordance/chip/区域，点击后进入对应 source lens-like editor；关闭后回到只显示 visible targets 的 Document surface。
- [ ] Invisible source strip 显示源码行号；行号不连续时用轻微间隔分组。
- [ ] Invisible source strip 复用 source editor/LSP bridge、source patch history 和 diagnostics；聚焦时可轻量高亮关联 rendered range。

## Phase 10: 桌面产品化、性能和复评

- [ ] 打开本地项目。
- [ ] 保存本地项目。
- [ ] 支持系统字体。
- [ ] package cache 持久化。
- [ ] autosave。
- [ ] recovery。
- [ ] 导出 PDF。
- [ ] 导出 SVG。
- [ ] 关闭重开后能恢复未提交草稿或提示恢复。
- [ ] 建立性能基准。
- [ ] 常见单页文档交互反馈目标低于 200ms。
- [ ] 建立真实渲染回归语料。
- [ ] 关键 fixtures 有截图或等价检查。
- [ ] 复查 Tinymist WASM source sync 是否成熟。
- [ ] 复查 Tyraria 相关 fork/实现是否已上游化。
- [ ] 判断 browser-only provider 是否能提供真实 click-to-source。
- [ ] 如果 WASM provider 不满足 source/doc 映射，不进入 MVP 主线。
- [ ] 如果要做 WASM provider，必须通过同一套 UX 和 source mapping 标准。

## UX 待验证问题

- [ ] 自动 trigger lens 优先验证轻量单行输入: `$<caret>$`、`#<caret>`、`@<caret>`；选区 lens 默认沿 Monaco/Tinymist LSP 可复用 source editor bridge 方向收敛，只有 Monaco spike 证明明确硬阻碍时才评估更轻的 inline 输入或其它 editor。
- [ ] 小范围 lens 出现在选区上方、下方或旁边时，哪种最不遮挡阅读。
- [ ] `$` 自动 inline math lens 出现在 caret 上方时，下面/旁边的实时数学 preview 怎样最克制且不遮挡正文。
- [ ] Inline math lens 的样式应接近一行轻量输入槽，不显示多余按钮、标题栏或说明文字。
- [ ] 中等块 lens 放页面 overlay 还是视口内可用位置。
- [ ] 大块复杂结构进入 Source/Split 的提示怎么做才不打扰。
- [ ] 多行 lens 的最大行数和内部滚动条阈值要通过真实 Fletcher/CeTZ 样例截图验证。
- [ ] 临时拖动 lens 时，如何保持不挡当前编辑区块且不让用户误以为位置会持久保存。
- [ ] Split/Source 中 active edit range 的浅高亮要足够可见，但不能像搜索结果或错误一样刺眼。
- [ ] Lens、Split source editor、Source-only editor 的 completion/hover UI 应保持克制，不要变成 IDE 式常驻 chrome。
- [ ] Invisible Parts Mode 的 source strip 要像写作工具的临时展开层，不像常驻 IDE panel。
- [ ] Selection ladder 对普通文本、数学和包输出是否自然。
- [ ] 扩选粒度如何让用户看得懂。
- [ ] 编译错误提示放在哪里最像写作工具，而不是 IDE。
- [ ] 文件树什么时候出现，如何保持默认写作界面清爽。
- [ ] Touying slide navigator 是否放进 Core MVP 之后。
- [ ] AI 功能后续作为解释和 patch 辅助时，如何不变成核心编辑唯一入口。

## 后置技术问题

这些先不要过早决定:

- [ ] sidecar 直接依赖 Tinymist crates，还是调用 Tinymist binary/LSP。
- [ ] SVG 第一版由 sidecar 产出，还是由前端 typst.ts renderer 产出。
- [ ] Monaco source editor 与 Tinymist LSP / language-service bridge 的具体 transport、model 生命周期、workspace URI、untitled URI 和真实文件 URI 细节。
- [ ] Web WASM provider 何时复评。
- [ ] 如果必须改 typst.ts 或 Tinymist，上游友好的最小改动是什么。
