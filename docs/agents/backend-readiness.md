# Tylina Backend Readiness

本文档记录当前独立 Tylina 仓库真实具备什么能力，避免后续 agent 把当前 scaffold、旧 typst.ts 原型、未来 sidecar 计划混在一起。

## 当前独立仓库状态

当前仓库已经有:

- Electron + Vite + React 桌面壳。
- pnpm workspace。
- Document / Source / Split 的初始 UI scaffold。
- `docs/agents/` 文档。
- `pnpm test`，当前通过 Vitest 跑最小 TypeScript 单元测试。
- `packages/document-intelligence`，提供最小 Document Intelligence Provider contract。
- Rust workspace 和 `crates/tylina-tinymist`，用于验证 Tinymist/Typst source mapping spike。
- `crates/tylina-tinymist` 已通过本地 `local/tinymist` crates 编译最小内存 Typst 文档，并用真实 frame/glyph span 调用 `tinymist_query::jump_from_click`。
- 最小 source mapping 集成测试覆盖: 从第一个重复文本源码 offset 找到页面点，再从页面点反查回同一个重复文本实例，不漂到第二个实例。
- 最小 source -> rendered 集成测试覆盖: 通过 Tinymist `jump_from_cursor` 从源码 offset 返回 rendered positions，再反查确认没有漂移到重复文本的其它实例。
- `tylina-tinymist` 仍保留一次性 JSON CLI 作为边界测试，同时新增 `--serve` JSONL 模式；serve 进程持有 `TinymistSourceSession`，可在内存文件更新后复用同一个 Tinymist universe 和当前成功 snapshot。
- `packages/document-intelligence/src/node/tinymist-sidecar-provider.ts` 已有实验性 Node-only adapter，可调用一次性 Rust CLI；同时新增 long-lived sidecar client，用 request id 管理 JSONL 响应并复用同一个 sidecar 进程。
- Rust sidecar、TypeScript Node adapter 和 Desktop main/preload bridge 已支持 `compileToSvgPages`，可从内存 workspace 生成真实 SVG 页面和 page metadata；Desktop main 当前走 long-lived sidecar client。
- Desktop main 已有实验性 document intelligence IPC service，preload 已暴露 `window.tylina.documentIntelligence` bridge；React renderer 已用真实 SVG pages 替换 scaffold preview，并且源码编辑后通过同一个 sidecar serve 进程重新编译。
- 已通过 Electron remote debugging 截图验证最小真实 SVG 页面显示为 `previewKind: "typst"`、`compileStatus: "success"`，DOM 中存在真实 SVG。截图: `/tmp/tylina-render.png`。
- 真实 SVG preview 的普通段落点击已通过 sidecar source mapping 写入 `selectedSourceRange`，验证路径是不读取 SVG 文本: source offset -> rendered page point -> DOM click -> rendered hit -> source range。
- 普通段落点击后会再次通过 Tinymist `renderedPositionsForSourceOffset` 把 source range 起点映射回 page point，并在真实 SVG preview 上显示 caret overlay。截图: `/tmp/tylina-caret.png`。
- `renderedPositionsForSourceOffset` 现在返回 provider-backed caret height；renderer 用 baseline + height 画 caret box，caret 会闪烁，且高度随当前位置 Typst text size 缩放。英文 16pt、中文 16pt、后续大字号 30pt 已有 Rust/TS 测试和 Electron/CDP 截图验证。截图: `/tmp/tylina-caret-english.png`、`/tmp/tylina-caret-chinese.png`、`/tmp/tylina-caret-large.png`。
- renderer 会把 2px caret overlay 居中到 provider 返回的 insertion x 坐标，而不是把光标条左边缘贴到该坐标；真实 Electron/CDP 已验证英文起点、`中|文`、`中文|` 和中文后英文的字符边界对齐。截图: `/tmp/tylina-caret-offset-recheck.png`、`/tmp/tylina-caret-cjk-boundaries.png`。
- 文本 caret 的竖直位置现在用实际 `TextItem` glyph visual bbox 的中心来放置，height 仍使用当前位置 `text.size`；这修正了中文行里 `baseline - text.size` 造成的视觉偏上。真实 Electron/CDP 用默认中英混排文档验证 `文|混` 局部黑字 bbox 为 `y=92..135`、蓝色 caret 为 `y=90..137`。截图: `/tmp/tylina-caret-cjk-vertical-fixed.png`、`/tmp/tylina-caret-cjk-vertical-fixed-crop.png`。
- 文本 selection box 现在复用 caret 的文本高度和 bottom 语义，而不是继续用旧 baseline 当 box bottom；同一个中文 source offset 的 caret 和 selection box 会返回相同 `y`/`height`。Rust provider 测试覆盖 `中文 English` 的 24pt 中文字符，真实 Electron/CDP 验证中文拖选和 Shift+Right 选区 overlay 高度与 caret 高度一致。截图: `/tmp/tylina-selection-height-cjk.png`、`/tmp/tylina-document-shift-right-selection-height-cjk.png`。
- TypeScript sidecar adapter 已处理 JS/editor UTF-16 offset 与 Rust/Tinymist UTF-8 byte offset 的边界转换；中文前后的 source offset 不能再直接透传给 Rust。
- `tylina-tinymist` 的 mock workspace 现在注入 Tinymist system font resolver，而不是只用 Typst embedded fonts；中文真实渲染不再落到 `Libertinus Serif` tofu 方框。Rust 测试会检查中文 glyph 的实际 font family，Electron/CDP 截图已验证中英文混排可读。截图: `/tmp/tylina-cjk-font.png`。
- 标题和 inline math 的 source offset -> rendered positions 已有 Rust 集成测试覆盖，修正了 cursor 位于文本叶子起点时只看前侧 leaf 而无法定位的问题。
- 标题和 inline math 的真实 SVG preview 点击已通过 Electron remote debugging 验证: 使用 provider-confirmed page-space hit point 点击窗口后，UI 写入 `selectedSourceRange` 并显示 provider-backed caret。截图: `/tmp/tylina-heading-math.png`。
- SVG preview wrapper 只作为视觉层，不接管 pointer events；点击坐标由页面 article 计算为 page-space coordinate，再交给 Tinymist sidecar，不读取 SVG 文本。
- Source mode 和 Split mode 左侧源码 editor 已能消费当前 `selectedSourceRange`，在从 Document 点击切换后把 selection/caret 定位到同一 main-file source offset。长源码切回 Source/Split 时会按当前 selected source range 滚入可视区域；`远处中文 English target` 已通过 Electron/CDP 验证。截图: `/tmp/tylina-source-sync.png`、`/tmp/tylina-source-pane-selection-scroll-zh-en.png`。
- Source/Split 左侧已经接入第一版 Monaco SourcePane surface: SourcePane 不再渲染裸 textarea/mirror DOM，而是把 `SourceEditorDocument` 的 URI、Typst language id、source text、selection/caret 和 content change 交给 Monaco model/editor；外部 source/selection 同步回 Monaco 时会抑制反向 selection 污染。这个能力目前只证明 code editor surface 边界，不代表完整 Tinymist LSP、语义高亮质量、active range decorations 或 workspace sidebar 已完成。
- Source editor 现在有第一版 language-service bridge 纯模型和 client/transport 边界: `WorkspaceState` 可以被整理成 untitled/project root URI、workspace folder、main file URI、memory files 和 resources，`SourceEditorDocument` 可以生成 LSP `textDocument/didOpen` / `didChange` / `didClose` 通知、completion/hover/signatureHelp/definition/references/prepareRename/rename position request、documentSymbol/selectionRange/semanticTokens document request、formatting/rangeFormatting request 和 diagnostics marker range；client 会把 open/change/close 转发给可替换 transport，把 completion/hover/signatureHelp/definition/references/documentSymbol/selectionRange/prepareRename/rename/formatting/rangeFormatting/codeAction/semanticTokens 作为 transport request 发出，并把 publishDiagnostics 映射回已同步文档的 source markers。增量 change、position、selectionRange、rangeFormatting 和 diagnostics 都用 UTF-16 LSP range 并覆盖中文/emoji；关闭文档会清掉该 URI diagnostics；没有 request transport 时 completion/hover/signatureHelp/definition/references/documentSymbol/selectionRange/prepareRename/rename/formatting/rangeFormatting/codeAction/semanticTokens 必须失败而不是返回假数据。这只是 renderer/model 层的 LSP 输入/映射合同，不代表真实 Tinymist workspace language features 已完整验收。
- Desktop main 现在有第一版 Tinymist LSP stdio transport 底座: 按标准 `Content-Length` JSON-RPC framing 编解码消息，能启动 `tinymist lsp` 风格进程，发送 request/notification，接收 response 和 `textDocument/publishDiagnostics` 等 server notification，并在进程退出时拒绝 pending request；UTF-8 Content-Length 覆盖中文消息。默认 dev 进程参数先尊重 `TYLINA_TINYMIST_LSP_COMMAND`，其次复用已构建的 `local/tinymist/target/debug/tinymist`，最后才回退 `cargo run --manifest-path local/tinymist/Cargo.toml -p tinymist-cli -- lsp`，避免真实 smoke 每次冷启动编译；注意 `tinymist` CLI 来自 `tinymist-cli` package。这只是进程/协议底座，本身不代表 LSP initialize/workspace lifecycle、Monaco UI 或编译/source mapping sidecar 已替换。
- Desktop main/preload 现在有第一版 Source editor LSP IPC 边界: renderer 可以通过 `window.tylina.sourceEditorLanguageService` 发送 request/notification，并订阅 main 从 Tinymist LSP transport 转发来的 server notification；窗口关闭时会清理 notification subscription。这个 service 是懒启动的: 只订阅 server notification 不会启动 Tinymist LSP 进程，第一次 renderer request/notification 才创建 transport。这只是 Electron IPC/preload 接线，不代表真实 Tinymist workspace lifecycle、Document/lens diagnostic UX 或完整 code action 质量已经完成。
- Renderer 现在有第一版 Source editor LSP IPC transport/session: `SourceEditorLanguageServiceClient` 可以通过 preload bridge 发送标准 `initialize` / `initialized`、`textDocument/didOpen` / `didChange` / `didClose`、completion/hover/signatureHelp/definition/references/documentSymbol/selectionRange/prepareRename/rename/formatting/rangeFormatting/codeAction/semanticTokens request，并把 `textDocument/publishDiagnostics` server notification 映射成已同步 source document 的 source markers。App 只在 Source/Split source editor surface 需要时 sync source editor documents；sync 时会把当前 active document 放在首位，同时 open/change workspace 里的其他 `.typ` memory files，回到 Document mode 时关闭这一组 workspace documents。Document-only 默认状态不会因此启动 LSP sync；font、package cache 和非 `.typ` model lifecycle 仍未完成。
- Source editor LSP session 现在会用 Tinymist 真实 `tinymist/fsChange` 同步第一版 workspace resources: 初始化后发送当前 `WorkspaceState.resources`，有 `contentsBase64` 的资源作为 base64 `ok` content，缺内容的资源作为 `err` file result；后续只发送内容变化 insert、消失 remove，关闭 Source/Split source surface 时 remove 已同步 resources。Tylina 的编辑器资源更新使用 `isSync: false`，因为真实 Tinymist compiler 会在 `ignore_first_sync` 下跳过 `isSync: true` 的 watcher-sync compile reason；真实 LSP smoke 已验证 `#read("data.txt")` 缺失资源 diagnostics 能被 `fsChange` 插入的内存 resource 清空。这证明 renderer session 到 Tinymist LSP 的资源同步边界存在，不代表真实文件树扫描、资源保存/重命名、字体资源、bibliography/package cache、离线错误 UX 或资源相关 language feature 质量完成。
- Source editor LSP 路径现在能响应第一版 Tinymist server-to-client request: main stdio transport 会把 Tinymist 发来的 server request 回成标准 JSON-RPC response，main service 对 `workspace/configuration` 返回已确认的 Tinymist client config，renderer initialize 会声明 `workspace.configuration` 并传入同一组 `initializationOptions`。这只补齐真实 Tinymist 握手所需的基础配置通路，不代表 memory files/resources/package cache lifecycle 或真实 completion/hover 质量已完成。
- Source editor LSP 路径现在有第一版 opt-in 真实 Tinymist smoke: `pnpm test:lsp-smoke` 会显式启动真实 `tinymist lsp`，完成 initialize/initialized、main + imported `.typ` didOpen，验证 imported symbol 的 completion/hover 响应、`textDocument/signatureHelp` 返回真实函数参数提示、`textDocument/definition` 能跳到 imported file、`textDocument/references` 返回 main/imported file references、`textDocument/documentSymbol` 返回 main/imported file symbols、`textDocument/selectionRange` 返回真实 selection chain、`textDocument/prepareRename` / `textDocument/rename` 返回真实 rename range 和 WorkspaceEdit text edits、`textDocument/formatting` 返回真实 formatter text edit、`textDocument/rangeFormatting` 请求能被真实 Tinymist 响应、`textDocument/codeAction` 请求响应、`textDocument/semanticTokens/full` 返回真实 token data，并验证真实 `textDocument/publishDiagnostics` 会在语法错误时发布、修复后清空。本机已用 `local/tinymist/target/debug/tinymist` 跑通；这证明最小真实进程链路可用，不代表 references/code action/document symbol/selection range/formatting 质量、resource rename、formatter 配置、Document/lens diagnostic UX、语义高亮主题质量、resources/package cache 或 Monaco UI 已完成。
- Source/Split 左侧 Monaco 现在会消费第一版 diagnostics source markers: renderer 按当前 `SourceEditorDocument.uri` 过滤 markers，按 Monaco model 的 UTF-16 offset 转换成 line/column marker，用独立 owner 写入 `setModelMarkers`，并在 model dispose/Source 隐藏时清理。HoverProvider 也会把已发布的 Tinymist diagnostics 按当前 URI 和 source offset 合并进 hover contents；LSP hover 请求失败时仍可显示已有 diagnostic hover。这只证明 Source/Split Monaco diagnostic underline/marker/hover 数据通路，不代表 Document-only/lens diagnostics、code action 质量、completion、hover、语义高亮质量或完整 Tinymist workspace/package cache 生命周期已经完成。
- Source/Split 左侧 Monaco 现在有第一版 completion/hover/signatureHelp/definition/references/document symbols/selection ranges/rename/formatting/code action/semantic tokens provider bridge: provider 只对当前 URI 匹配且 session 已 open 的 model 发 request，把 Monaco position/range/document 转为 source offset/range/document，经 renderer session client 请求 LSP completion/hover/signatureHelp/definition/references/documentSymbol/selectionRange/prepareRename/rename/formatting/rangeFormatting/codeAction/semanticTokens，再把 response 转成 Monaco suggestions/hover/signature help/definition links/reference locations/document symbols/selection range chains/rename locations/workspace text edits/formatting text edits/actions/`Uint32Array` semantic tokens；没有 session、URI 不匹配、document 未 open 或 request 失败时返回空结果，不生成假 completion/hover/signatureHelp/definition/references/document symbols/selection ranges/rename/formatting/code action/semantic token。Monaco completion trigger characters 已对齐 Tinymist LSP 初始化声明的 `#`, `(`, `<`, `,`, `.`, `:`, `/`, `"`, `@`，signature help trigger characters 已对齐 Tinymist 的 `(`, `,`, `:`；Completion initialize 已向 Tinymist 声明 `completionItem.insertReplaceSupport`，Signature help initialize 声明 `dynamicRegistration: false`；completion 第一版会使用 LSP `CompletionItem.textEdit` 的 precise range/newText 和 `InsertReplaceEdit` 的 insert/replace ranges，在 Monaco UI 传入真实 enum 时把 `insertTextFormat: 2` 映射成 snippet insertTextRules，把合法 `additionalTextEdits` 映射成 Monaco text edits，把合法 `labelDetails` 映射成 Monaco structured label，并把合法 completion `command` 映射成 Monaco suggestion command；这还不包含 completion resolve、commit characters、tags、itemDefaults 或 lens 内参数提示 UX。Definition initialize 声明 `linkSupport: true`，并把 LSP `LocationLink` / `Location` 转成 Monaco target range；References initialize 声明 `dynamicRegistration: false`，并把 LSP `Location[]` 转成 Monaco locations；Document symbols initialize 声明 hierarchical symbols，并把嵌套 LSP `DocumentSymbol[]` 转成 Monaco document symbols；Selection range initialize 声明 `dynamicRegistration: false`，并把嵌套 LSP `SelectionRange` parent chain 转成 Monaco selection range chain；Rename initialize 声明 `prepareSupport: true`，并把 `prepareRename` range/placeholder 和 `WorkspaceEdit.changes` / text-document `documentChanges` text edits 映射到 Monaco；Formatting initialize 声明 document/range formatting capability，并把 LSP `TextEdit[]` 映射成 Monaco formatting edits；Semantic tokens 使用 Tinymist 源码中的 legend 顺序，initialize 声明 `dynamicRegistration: false` 和 full request；Code action 第一版只映射 LSP command 和 WorkspaceEdit text edits，不宣称支持 resource operations、跨文件 resource rename 或真实 quick fix 质量。这证明 Monaco provider 通道可用，不代表真实 Tinymist completion/hover/signatureHelp/definition/references/code action/document symbol/selection range/rename/formatting 质量、语义高亮主题质量、workspace/imported file 生命周期、workspace outline UI、Document selection ladder 集成或 Document/lens diagnostic UX 已完成。
- Source/Split 左侧 Monaco 现在有第一版 active range decoration: 失焦状态下，右侧 Document 或其它 surface 产生的 provider-backed source range 会作为 Monaco decoration 浅高亮；collapsed source range 会显示非交互 mirror caret；左侧 source editor 获得焦点时清除这些 decoration，保留 Monaco 原生 caret/selection/IME。真实 Electron/CDP 已验证点击右侧蓝色 `#rect(fill: blue)[test]` 结构对象后，左侧 source line 18 出现 range decoration，截图: `/tmp/tylina-monaco-active-range-decoration.png`；点击右侧普通文本后左侧出现 mirror caret，Source 获焦后清除，截图: `/tmp/tylina-monaco-inactive-caret-decoration.png`。这仍不是完整失焦 mirror selection、双向 scroll sync 或 active edit range 全矩阵。
- Renderer 现在有第一版 Typora-like workspace sidebar UI/main-file switch 切片: 左侧 workspace rail 可收起，当前 untitled workspace 会显示 folder-aware `.typ` 文件树和 resources，`.typ` 文件行可以双击切换当前 main file，非 `.typ`/resource 不会被当作 main file；Source-only 不再作为用户模式入口，Split 只是 Document surface 旁边多显示左侧 Monaco source editor。真实 Electron/CDP 已验证 Document/Split 下 sidebar 与 editor shell 布局不遮挡，截图: `/tmp/tylina-workspace-tree-document.png`、`/tmp/tylina-workspace-tree-split.png`。这只是 UI/state 纵向切片，不代表真实打开/创建项目、文件系统扫描、多 workspace collection、保存/未保存恢复、资源/字体/package lifecycle、diagnostics workspace 归属或多文件真实窗口操作完成。
- Document mode 已有第一版 source-backed 文本输入切片: 点击真实 SVG preview 后，Tinymist hit range 在 Document mode 折叠为 caret；普通字符、Enter 和 Backspace 都回写 main source，并推进 source revision。
- Document-only 已接入第一版方向键移动: 左右按 JS/source 字符 offset 移动，上下按 source line/column 移动；移动后清空旧 rendered positions，等待真实 provider 重新映射。它还不是最终视觉行导航。曾经存在的 collapsed caret 无 text position -> 自动请求 selection ladder -> structure selection fallback 已删除；当前 renderer 只把 provider 返回的 `text` position 画成 caret，不再把 element/空结果自动改成 selection。显式结构选择仍应通过 click hit、方向键边界 probe、Backspace/Delete probe 或后续 DocumentTarget/placeholder 路径完成。
- Document mode 已接入第一版结构边界 Backspace/Delete 保护选择: Backspace 在 `#rect[<caret>ABC]` 或 `#rect(...)<caret>` 这类边界会先选中完整 code expression，不先删除结构 marker；Delete 在 `#rect(...)` 左边界会先 probe `#` 后的 provider selection ladder，选中包含 `#` 的完整 expression，不先删除 `#`。picker 现在会拒绝把前面的 `#set ...` / top-level parent range 误当作当前 `#rect(...)`。真实 Electron/CDP 已验证 Delete 第一下只选中完整 `#rect(width: 28pt, height: 14pt)` 且 source 不变，第二下才删除结构。截图: `/tmp/tylina-delete-rect-structure-selects-first.png`、`/tmp/tylina-delete-rect-structure-deletes-second.png`。这仍不是完整 DocumentTarget code navigation；含内部文本的进出规则、figure/table caption 和 invisible scripts 仍未完成。
- Document mode 的 Delete 和 paste 已接入同一条 source-backed replacement 路径；Delete 按 JS source offset 删除光标后的一个字符，paste 读取 `text/plain` 并插入或替换当前 source range。
- Document mode 的 copy/cut 已接入当前 selected source range: copy 只从 main-file source range 写入 `text/plain`，cut 通过 pending draft 删除非折叠 range；collapsed caret 上的 cut 不会像 Delete 一样删除下一个字符。
- Document mode 输入后不会继续显示旧 caret 坐标；renderer 会清空旧 rendered positions，等待真实重编译成功后再用 Tinymist `renderedPositionsForSourceOffset` 把新 source offset 映射回页面 caret。
- Desktop renderer 现在持有共享 `HistoryState`，Document 输入和 Source mode 源码修改都会进入 `source-patch` transaction；Document mode 支持第一版 `Mod/Ctrl+Z` undo 和 `Mod/Ctrl+Shift+Z` / `Ctrl+Y` redo。
- 连续普通 Document 文本输入使用 `historyGroup: document-text-input` 合并 source patch；每次输入仍推进 source revision，但 undo stack 只保留一个合并后的 patch。Enter、paste、删除类操作和移动光标后的输入不带入同一个连续输入事务。
- Document mode 已有第一版 IME composition commit: `keydown` 在 `isComposing` 时不写入普通字符，`compositionend.data` 会作为一次 source patch 写回 main source；如果平台/输入法把最终文本写进 input bridge 的 textarea value 或 `InputEvent.data`，非 composing `input` 事件也会走同一条 composition commit source patch 路径；composition commit 不并入普通连续输入 history group。
- Desktop renderer 单元测试覆盖英文插入、英文 range 替换、Enter 新行、英文 Backspace、中文插入、中文 Backspace、英文 Delete、中文 Delete、range Delete、中英文 paste、带换行 paste、Document source patch undo/redo、Source mode 修改进入同一套 history、连续英文输入合并、连续中文输入合并、Enter/paste 不合并、移动光标后不合并、中文 composition commit 和 composition commit 不并入普通输入 history group；中文测试按 JS/editor UTF-16 source offset 和 column 验证，不按 Rust/Tinymist UTF-8 byte offset 直接计数。
- 已通过 Electron remote debugging/CDP 验证真实窗口里的 Document mode 中英文输入: 最终 source 为 `Hello typed world.` 和 `中文输入光标继续。`，中文 caret column 为 4，输入后重编译成功并显示 provider-backed caret。截图: `/tmp/tylina-document-input-cjk.png`。
- 已通过 Electron remote debugging/CDP 验证真实窗口里的 Document mode Delete 和 paste: 最终 source 为 `Hello orld.` 和 `中文粘贴 English 光标继续。`，输入后重编译成功并显示 provider-backed caret。截图: `/tmp/tylina-document-delete-paste-cjk.png`。
- 已通过 Electron remote debugging/CDP 验证真实窗口里的 Document mode undo/redo: 输入 `X` 后 undo 会把 source 恢复为原文，redo 会恢复为 `Hello Xworld.`，两步都会等待真实重编译并显示 provider-backed caret。截图: `/tmp/tylina-document-undo-redo.png`。
- 已通过 Electron remote debugging/CDP 验证真实窗口里的连续 Document mode 普通输入合并: 连续输入 `abc` 后一次 undo 恢复原 source，一次 redo 恢复 `Hello abcworld.`，两步都会等待真实重编译并显示 provider-backed caret。截图: `/tmp/tylina-document-merged-undo-redo.png`。
- 已通过 Electron remote debugging/CDP 验证真实窗口里的中文 composition commit: composing keydown 没有写入普通字符，`compositionend` 提交 `输入` 后 source 变为 `中文输入光标继续。`，重编译成功并显示 provider-backed caret。截图: `/tmp/tylina-document-ime-composition-cjk.png`。随后补充验证了最终文本通过 input bridge 的 textarea value / `InputEvent.data` 到达时也会写回 source: 在 Document mode 点击中文段落后，bridge input 提交 `输入法`，source 变为 `中文输入法预览样例，用来验证中英文混排。` 并真实重渲染。截图: `/tmp/tylina-document-ime-input-event-cjk.png`、`/tmp/tylina-document-ime-input-event-cjk-document.png`。2026-07-04 又补充验证了 input bridge 不再固定在左上角 1px 控件上，而是锚定到 provider-backed caret: bridge 左边界与 caret 中心 x 差为 0px，y 差约 1.99px；bridge 上普通 `keydown` 不推进 source revision，ArrowRight 仍能移动 Document caret；composition preedit `ni` 期间 source revision 不变，`compositionend.data` 提交 `你` 后 source revision 只前进一次，后续 stale pinyin input 不会二次污染。截图: `/tmp/tylina-document-ime-preedit-anchored.png`、`/tmp/tylina-document-ime-bridge-anchored.png`。这些仍只证明 CDP 手造 composition/input 路径和输入桥锚定，不代表 macOS/Windows/Linux 真实中文输入法候选条、preedit、确认/取消、回车/空格选词和 Backspace 改候选全部可用；后续必须用真实系统输入法复现并修复。
- Document mode 已有第一版 IME preedit draft compile 路径: composing input 会生成 `document-composition-preview` patch，把 preedit 文本写入 rollback-only compile workspace 并触发真实 Typst 渲染；成功 preedit preview 不推进 committed source revision/history，compositionend 或后续 composition input fallback 再用最终中文替换原始 source range。Renderer state 测试覆盖 preedit 渲染、commit 替换和 cancel 回滚；真实用户验证 macOS 中文输入已可正常输入。截图: `/tmp/tylina-document-ime-preedit-rendered.png`、`/tmp/tylina-document-ime-commit-replaces-preedit.png`。
- Document mode 已有第一版 draft/committed source 分层: Document 输入先进入 pending draft，App 用 draft workspace 尝试真实 Typst 编译；编译成功后才 promote 到 committed workspace/history/source revision，编译失败时保留上一版 committed workspace、history、source revision 和成功 SVG。
- Source mode 在 failed draft 后会显示当前 draft 方便修正；如果源码改回 committed 内容，会清掉 pending draft，不额外创建 source revision。
- 已通过 Electron remote debugging/CDP 验证真实窗口里的中英文混合 draft: 在 `Hello world. 中文继续。` 中输入 `$` 后 Typst 编译失败，`sourceRevision` 和 `renderGeneration` 保持不变，旧 preview 仍能 click-to-source 到 committed source offset；随后在中文位置提交 `输入 typed `，编译成功后 source promote 为 `Hello world. 中文输入 typed 继续。`，source revision 前进并显示 provider-backed caret。截图: `/tmp/tylina-document-draft-failed-retains-committed.png`、`/tmp/tylina-document-draft-success-promotes-mixed-zh-en.png`。
- Source lens 现在有第一版 live draft: lens 输入生成临时 preview patch，并用 120ms debounce 触发真实编译；编译成功时更新 SVG，但 committed source revision/history 不前进；提交后才写入 source patch history，Document undo 可恢复提交前 source。编译失败时保留上一版成功 preview，并只在 lens 内显示局部错误，不显示全局 compile banner。
- 已通过 Electron remote debugging/CDP 验证真实窗口里的中英混排 source lens live preview、局部错误、提交和 undo: `English` 可预览为 `English live 中文`，坏草稿 `$ broken 中文` 只在 lens 内显示错误，提交 `English committed 中文` 后 source 前进，随后 undo 恢复原文。截图: `/tmp/tylina-source-lens-live-preview-zh-en.png`、`/tmp/tylina-source-lens-live-error-local-only-zh-en.png`、`/tmp/tylina-source-lens-live-commit-zh-en.png`、`/tmp/tylina-source-lens-live-undo-zh-en.png`。
- 已通过 Electron remote debugging/CDP 验证 source lens debounce: 快速输入 `English debounce 中文` 期间只出现 1 次 `compiling` 事件和 1 次 renderGeneration 前进，中间草稿不会排队编译。截图: `/tmp/tylina-source-lens-debounce-zh-en.png`。
- 已通过 Electron remote debugging/CDP 验证第一版 source lens 边缘定位: 中英混排 `右下中文 English lens` 位于页面右下时，lens data placement 为 `left/above`，视觉上保持在页面内，并位于 selection box 左侧和上方。截图: `/tmp/tylina-source-lens-edge-positioning-zh-en.png`。
- `<label>` trigger lens 只有手造 provider-backed range 的单元测试证据，真实 Document-only 路径仍未完成: 点击/键盘移动到 heading 尾部后输入 `<` 目前不能算已实现；后续必须用真实 Document 点击/键盘路径、source unchanged、lens draft、commit/cancel 和截图重新验收。普通段落裸 `<` 仍应走普通字面输入，不触发 lens。
- Renderer state 已支持第一版跨文件 source lens draft: imported workspace file 的中英混排 selected source range 可以生成 source lens preview draft；draft compile workspace 只更新对应 imported file，不改写 main source；提交后形成 imported file path 的 source patch history，undo 可还原 imported file。App 的 compile request key 已覆盖非 main file draft 内容，避免 imported file lens 输入不触发重编译或旧 draft 编译结果被接受。这个能力目前由 renderer 单元测试验证，还没有真实窗口多文件入口截图。
- Renderer state 和 App Source/Split pane 已支持第一版跨文件 fallback: selected source range 属于 imported file 时，source pane 会显示该 file 的源码并定位 selection；在 source pane 中编辑 imported file 会形成该 file path 的 source patch，main source 不被改写，undo 可还原 imported file，pane 不会在编辑后跳回 main file。这个能力目前由 renderer 单元测试验证，还没有真实窗口多文件入口截图。
- Source/Split source editor selection 现在会写回 selected source range；非折叠 source range 不再被 Document mode 虚构为单点 caret，而是用 Tinymist `renderedPositionsForSourceOffset` 分别解析 start/end，并在真实 SVG preview 上显示半透明 selection box。
- Split mode 已有第一版 active editing surface 状态: 左侧 source editor 和右侧 Document preview/input bridge 可以分别成为当前输入面。真实 Electron/CDP 已验证从 Source 进入 Split 后，点击右侧中文段落会让 `activeEditingSurface` 变成 `document`、focus 留在 `documentInputBridge`，输入 `R` 会写回 Typst source、真实重编译成功并显示 provider-backed caret，左侧 source editor 不会抢焦点。截图: `/tmp/tylina-split-document-surface-input.png`。
- Split mode 已有第一版可拖拽分隔线: Source editor 与 Document preview 之间的 separator 会按 pointer/keyboard 更新 source pane ratio，并把 ratio 写入 `localStorage` view preference；它只改变 view state，不写入 Typst source/history，也不切换 active editing surface。真实 Electron/CDP 已验证拖拽后 source/document 宽度变更且 preview 仍可见，截图: `/tmp/tylina-split-resizer-dragged.png`。这不代表完整双向 scroll sync、active range decoration 或 source editor 视觉等价完成。
- 已通过 Electron remote debugging/CDP 验证真实窗口里的 Source -> Document selection overlay: 在 Source mode 选中 inline math 源码 `x + y` 后，Document preview 显示 provider-backed selection box 且不显示 caret；随后点击普通文本 `continues` 会清除 selection box 并恢复 provider-backed caret。截图: `/tmp/tylina-source-selection-overlay-math.png`、`/tmp/tylina-document-click-caret-after-selection.png`。
- Source/Split 的非折叠 source range overlay 现在优先走 Tinymist sidecar 的 `sourceRangeToRenderedSelectionBoxes`，由 Typst frame/glyph/shape/image spans 收集 source range 内真实可见内容并按视觉行分组；renderer 不再只用 range start/end 两个 caret 点合成单个 selection box。
- 已通过 Electron remote debugging/CDP 验证真实窗口里的跨源码行 selection overlay: 在 Source mode 选中 `English line.\n第二行中文 mixed English` 后，Document preview 显示两个 provider-backed selection boxes，覆盖中英文混排的跨视觉行内容。截图: `/tmp/tylina-cross-line-selection-boxes.png`。
- Document mode 已有第一版 source-backed selection 输入入口: Shift+Left/Right 从已有 caret 扩选/缩选 source range；Shift+Up/Down 按 source line/column 扩选/缩选；Primary+Left/Right 按第一版 source-local semantic boundary 移动，Shift+Primary+Left/Right 按同一边界扩选；Shift+Click 从现有 anchor 扩到点击处 provider focus range；double-click 从 provider hit 落到 source 后选择 identifier-like run 或连续 CJK run；鼠标拖选用 provider rendered page point -> source range 合成同文件 range，并在 pointermove 阶段实时更新 provider-backed Document 高亮。这些路径都继续通过 Tinymist source range -> rendered selection boxes 显示 Document 高亮，并同步到 Source mode。真实 Electron/CDP 已验证中文段落 Shift+Right、Shift+Up、Shift+Click、英文/中文双击、拖选、拖动中高亮和 `English` 上的 Primary+Right / Shift+Primary+Right 边界移动，截图: `/tmp/tylina-document-shift-arrow-selection-cjk.png`、`/tmp/tylina-document-shift-up-selection-cjk.png`、`/tmp/tylina-document-shift-click-selection-cjk.png`、`/tmp/tylina-document-double-click-word-english.png`、`/tmp/tylina-document-double-click-word-cjk.png`、`/tmp/tylina-document-drag-selection-cjk.png`、`/tmp/tylina-document-drag-live-selection-cjk.png`、`/tmp/tylina-document-primary-word-boundary.png`。2026-07-04 又补充修正 Split selection 第一版双向同步: 右侧 Document 拖选会同步到左侧 Source editor selection/caret，左侧 Source editor selection 会刷新右侧 provider-backed selection boxes。截图: `/tmp/tylina-split-selection-sync.png`。这些仍不是完整跨页/跨文件/结构对象 selection、真正视觉行选择、拖动自动滚动或完整 source editor/LSP surface 完成。
- Selection ladder 已有第一版键盘缩选: Primary+Shift+ArrowUp 扩到 provider 返回的下一层，Primary+Shift+ArrowDown 从 UI 保存的 provider-backed ladder 历史缩回上一层，不从 SVG/DOM 或源码文本猜测更小范围。真实 Electron/CDP 已验证 `Typst` caret 扩到整行后缩回原 caret。截图: `/tmp/tylina-selection-ladder-primary-shift-down.png`。
- 已通过 Electron remote debugging/CDP 验证真实窗口里的 Document selected source copy/cut: Source mode 选中中英文混排 `中文 selected English ` 后，Document preview 显示 selection box；copy/cut 都写入同样的 `text/plain`，cut 后 source 变为 `Hello world.` 和 `第二行继续。`，真实重编译成功后 selection box 清空并显示 provider-backed caret。截图: `/tmp/tylina-document-copy-selection.png`、`/tmp/tylina-document-cut-selection.png`。
- `tylina-tinymist` 现在会把非文本 shape hit 的 span 保留为非折叠 source range，并让该 source range 的 start/end 映射到 shape bbox 左右边界；这让现有 Document selection overlay 可以覆盖真实 rendered shape，而不是退化成空 caret。
- 已通过 Electron remote debugging/CDP 验证真实窗口里的 shape click 完整 code expression range: 点击 `#rect(width: 40pt, height: 20pt)` 渲染出的矩形后，Document preview 显示覆盖矩形的 selection box，Source mode 同步选中完整 `#rect(width: 40pt, height: 20pt)`，同页中文英文文本正常渲染。截图: `/tmp/tylina-shape-click-source-range.png`、`/tmp/tylina-rect-complete-code-expression-range.png`、`/tmp/tylina-rect-complete-code-expression-source.png`。
- `tylina-tinymist` 现在会把 block equation 内部 click 扩成整个 equation body 的非折叠 source range；inline math 仍保留 caret/局部定位语义。这个范围的 start/end 可继续映射回 rendered equation 边界，用于 Document selection overlay。
- 已通过 Electron remote debugging/CDP 验证真实窗口里的 block math click 粗 range: 点击 display equation 内部后，Document preview 显示覆盖数学块的 selection box，Source mode 同步选中 `x^2 + y^2 = z^2`。截图: `/tmp/tylina-block-math-source-range.png`。
- `tylina-tinymist` 现在会把 `#figure(...)` 内部非文本主体 click 扩成整个 figure 调用的非折叠 source range；figure range 的 start/end 会用 Typst frame 中真实 span 的可见内容 bounds 映射回 rendered edges。Rust provider 测试和真实 sidecar/Vitest 测试都覆盖了中英文混排 caption，以及 JS/UTF-8 offset 转换。
- 已通过 Electron remote debugging/CDP 验证真实窗口里的 figure body click 粗 range: 点击 figure 内部矩形主体后，Document preview 显示覆盖 source-backed figure 内容的 selection box，Source mode 同步选中完整 `figure(...)` 调用，同页中英文 caption 和后续文本正常渲染。截图: `/tmp/tylina-figure-source-range.png`。
- 源码修改后如果下一次 Typst 编译失败，renderer 保留上一版成功 SVG preview；保留的旧 preview snapshot 仍带旧 source revision，因此点击旧预览会被 stale guard 拒绝，不会映射到当前坏源码。截图: `/tmp/tylina-compile-failed-retains-preview.png`。
- 编译失败时 UI 会保留当前模式，底部显示轻量错误提示，并只展示清理后的 Typst 错误摘要，不泄漏 Electron IPC wrapper；切到 Split 后仍可看到上一版成功 SVG。截图: `/tmp/tylina-compile-error-notice.png`。
- provider unavailable 已有用户可见轻量状态: 无 preload/provider 时 root 标记为 `unavailable`，显示底部 notice，不启用 Document 点击/键盘编辑；provider 可用时 root 标记为 `available` 且不显示 notice。默认 Typst fixture 覆盖中文和英文。截图: `/tmp/tylina-provider-unavailable.png`、`/tmp/tylina-provider-available.png`。
- 已通过 Electron remote debugging 验证: 启动后使用同一个 long-lived sidecar serve 进程，Source mode 输入有效 Typst source 后重新编译为两页成功预览，当前小文档从 input event 到 `compileStatus: "success"` 约 52.5ms。截图: `/tmp/tylina-persistent-sidecar-layout.png`。
- 真实 Typst SVG preview 已去掉外层上/左右边距和居中缩窄；页面贴预览容器左上显示，只有相邻页面之间使用 8px `#fafafa` 分隔条。截图: `/tmp/tylina-persistent-sidecar-layout.png`。
- 真实 Typst SVG preview 的 page/SVG 宽度按当前 preview pane 的剩余可用宽度铺满；click 坐标按实际 DOM rect 反算回 Typst page-space。
- 多文件后端第一步已验证: `workspace.files` 中的 imported Typst file 会进入真实 Tinymist sidecar；最小 `#import "dep.typ"` fixture 覆盖 imported file 内中英混排 source offset -> rendered positions，并从 rendered point 反查回 `dep.typ` 的 source range。
- long-lived sidecar serve session 现在会把每次请求里的 `workspace.files` 视作完整 memory file set；如果上一轮存在的 imported memory file 在下一轮请求中消失，session 会从 Tinymist universe 中移除它，不能继续用 stale import 编译。
- workspace resource 后端第一步已验证: TypeScript sidecar client 会把带 `contentsBase64` 的 workspace resources 发给 Rust sidecar，Rust sidecar 解码后写入 Tinymist MockWorkspace bytes；真实 `#image("asset.svg")` 可以从内存 SVG resource 编译成 SVG page。中英混排文档里的 image source range 已能生成 provider-backed selection box，并从 image hit 回到完整 image 调用。`read("data.txt")` 和 `csv("items.csv", row-type: dictionary)` 也已验证可以读取内存 data resource bytes；long-lived serve session 更新 CSV data resource 后下一次编译结果会变化。当前只验证内存 SVG image resource 和 text/CSV data resource，不代表完整图片/数据/字体 UX。
- package 后端第一步已验证: sidecar world 使用内存 workspace 作为 source/resource truth，workspace root 内缺失文件不会回落到磁盘；`@preview` package root 通过 Tinymist `HttpRegistry` 和 system package cache 解析，包文件由 system access 读取。缓存中的 `@preview/showybox:2.0.4` 可以真实编译，showybox body 的中英混合 source offset 可以映射到 rendered position，body source range 可以生成 provider-backed selection boxes。`@preview/cetz:0.4.2` 的 canvas/content 中英混合 label、`@preview/cetz-plot:0.1.3` 的 plot legend 中英混合 label、`@preview/lilaq:0.6.0` 的 diagram/plot legend 中英混合 label、`@preview/fletcher:0.5.8` 的 diagram/node 中英混合节点、`@preview/theorion:0.4.0` 的 theorem body 和 `@preview/touying:0.7.3` 的 simple-theme slide body 也已通过 provider、JSON sidecar CLI 和 TypeScript long-lived client 验证 rendered position 与 selection boxes；cetz-plot/Lilaq legend label 和 Touying slide body 还验证了 rendered point -> source range，CeTZ/Fletcher label 可以通过 selection ladder 扩到 bounded canvas/diagram parent range，Theorion body selection ladder 能扩到 theorem call/block，Touying 不同 slide body 能映射到递增 pageIndex，且 first/second slide body selection boxes 不混入其它 slide page。CeTZ canvas/content 的中英混合 label 和 Fletcher diagram node 的中英混合 label 已通过真实 Electron/CDP 验证能显示 selection box 并打开 source lens；cetz-plot plot legend label、Theorion theorem body、Lilaq plot legend label 和 Touying first slide body 也已通过真实 Electron/CDP 验证 source lens live preview 和提交回写。截图: `/tmp/tylina-cetz-source-lens-ui-zh-en.png`、`/tmp/tylina-fletcher-source-lens-ui-zh-en.png`、`/tmp/tylina-cetz-plot-source-lens-edit-zh-en.png`、`/tmp/tylina-cetz-plot-source-lens-committed-source-zh-en.png`、`/tmp/tylina-theorion-source-lens-edit-zh-en.png`、`/tmp/tylina-theorion-source-lens-committed-source-zh-en.png`、`/tmp/tylina-lilaq-source-lens-edit-zh-en.png`、`/tmp/tylina-lilaq-source-lens-committed-source-zh-en.png`、`/tmp/tylina-touying-source-lens-edit-zh-en.png`、`/tmp/tylina-touying-source-lens-committed-source-zh-en.png`。这一段是 evidence ledger，不是 completion checklist: 当前还没有 package path/cache path UI、离线/下载错误 UX、packaged sidecar 路径验证、Touying slide navigator UI，也没有 CeTZ/Fletcher/cetz-plot/Lilaq/Theorion/showybox/Touying 的完整 Level 3 UX 验收。
- rendered hit contract，限制 hit 只包含 page coordinate、page size/page offset、render generation、source revision。
- 最小 workspace 状态类型和测试，覆盖 root、main file、files/resources、source revision、render generation。
- stale render / source revision 防护测试，旧预览不会调用 source mapping。
- provider unavailable fallback 和 renderer 状态测试，provider 缺失时不伪造 source range。
- 第一版首屏 loading/progress runtime 状态: preload/provider 可用时不再先显示 source-derived scaffold preview，而是以 `previewKind: "loading"`、`compileStatus: "first-render-pending"` 启动；first render pending 没有 page metadata、没有假 caret、没有 Document 点击/键盘编辑/source lens；first render failed 显示错误空状态且不回退 scaffold。已用 Vitest 和真实 Electron/CDP 验证，截图: `/tmp/tylina-first-render-loading.png`、`/tmp/tylina-first-render-success.png`。
- Desktop renderer 的 scaffold editor state，明确 `previewKind: "scaffold"` 和 `compileStatus: "scaffold"`。
- `tylina:rendered` scaffold 事件和 test-mode snapshot，暴露 active mode、compile status、render generation、source revision、main file、selected source range 和 page metadata。
- 最小 source patch history，覆盖 source patch transaction、undo、redo 和 source revision 单调递增。
- 初始化阶段验证过 `pnpm typecheck`、`pnpm build`、Electron binary version 和 `pnpm dev` smoke。

当前仓库还没有:

- 更复杂结构的 click-to-source/caret/selection 验证；当前补到了 rendered shape click、block math click、figure body click、跨源码行 source range -> 多 selection boxes、selection ladder 从中英文 figure caption 文本扩到 bounded `figure(...)` 调用，以及 showybox、CeTZ、cetz-plot、Lilaq、Fletcher、Theorion、Touying package 小样例的 source offset/selection boxes fixture；还没有覆盖更多跨元素 range。
- 完整 Document mode 编辑模型: 第一版 Document draft/committed source、source lens live draft、source lens 边缘定位、plain text copy/cut、Shift+Left/Right/Up/Down 文本选区、Shift+Click 文本选区、double-click 文本选词、同页同文件鼠标拖选/实时拖动反馈和 selection ladder 键盘缩选已有，但 Source/Split 草稿边界、更完整 source lens positioning/复杂块 fallback、真实平台 IME/composition 全路径、selection/scroll 全路径稳定性、真正视觉行 Shift+Up/Down、跨页/跨文件拖选、拖动自动滚动、三击、结构对象扩选/缩选、中文词典分词、富剪贴板语义和局部错误恢复都还没有完成。
- 首屏加载/进度状态已经有第一版 first render pending / first render failed 产品路径，但还没有拆出 provider initializing、资源/字体/包加载、package 下载/cache 和打开项目的大粒度进度步骤。
- 空结构 caret 的正式 preview-only placeholder / anchor 机制还没有完成。空标题、空列表、空枚举、空术语项、连续空段落、空样式 run 和 marker 后空内容仍需要用真实 Typst fixture 验证 anchor span/bounds、source offset map、Backspace/Delete、IME 和方向键行为；旧 fake caret、相邻内容 heuristic、纯空白 selection 或隐藏 overlay 都不能当最终方案。
- Typst 内置 marker 的完整 Document 写作语义还没有完成。`=`, `-`, `+`, `/`, `*`, `_` 应默认走 Document 直接反馈；`$`, `#`, `@` 已有第一版自动 trigger lens，`<label>` 真实 Document trigger 尚未完成；mode/context、identifier 边界、reference/label completion 和 on-enter 行为应尽量参考 Tinymist/Typst source context/LSP，而不是前端正则。
- Raw/code block 的正式路径还没有完成。需要验证 inline raw 直接编辑、fenced code block 原位编辑、语言 tag 浮动编辑框、Codly/Zebraw 装饰输出的 raw line/column mapping，以及 mmdr/Mermaid rendered diagram -> raw block source lens。
- 第三方包通用体验还没有完成。当前 package fixture 和 source lens 切片只证明部分后端/source mapping/lens 方向成立；CeTZ、cetz-plot、Lilaq、Fletcher、theorem/theorion、showybox、Touying 都需要按最新 Document target / active edit range / editing surface / automatic lens / Source-Split fallback 方案重新研究和验收。
- Source/Split 的完整双向滚动同步和完整源码编辑体验；当前只有第一版 Monaco surface、language-service bridge 纯模型、renderer client/transport 边界、main 侧 Tinymist LSP stdio transport 底座、Electron IPC/preload 边界、renderer IPC session 的标准 initialize/open/change/close、diagnostics range 映射到 Monaco markers/hover 的纵向切片、completion/hover/signatureHelp/definition/references/documentSymbol/selectionRange/rename/formatting/codeAction/semanticTokens provider bridge、workspace sidebar/main-file switch UI、Split resizer、active range decoration、selected source range 打开时滚入可见区域，还没有真实 Tinymist completion/hover/signatureHelp/definition/references/code action/document symbol/selection range/rename/formatting 质量验收、Document/lens diagnostic UX、formatter 配置/触发时机、语义高亮主题质量、完整双向 scroll sync、完整打开/创建 workspace UI 或 Tinymist memory files/resources/package cache lifecycle。
- native sidecar。
- 完整多文件 workspace UX: 后端第一版 `#import` memory files/source mapping 已验证，renderer state 已能对 imported file 做 source lens draft/commit/undo，Source/Split pane 已能跟随 imported file range 并编辑该 file；`#include` memory files/source mapping 和 included file 更新编译已验证；内存 SVG image resource、text/CSV data resource、默认 system `@preview` package cache 的第一版编译/source mapping 已验证；workspace sidebar/main-file switch UI 已有第一版 untitled 切片。但打开/创建项目、真实文件树扫描、保存/恢复、完整图片/数据/字体资源、可配置包缓存路径、UI/IPC 层完整 memory files/resources 同步和真实窗口跨文件/source lens/package selection UX 还没有完成。
- diagnostics 流程。
- packaged native sidecar；当前开发路径仍通过 `cargo run -- --serve` 启动长期进程，后续需要替换成打包后的 sidecar binary。
- packaged/native 场景下的跨平台字体发现验收；当前已走系统字体发现，但还没有在打包后的 sidecar 上做 macOS/Windows/Linux 验证。

`apps/desktop/src/renderer/src/App.tsx` 在 preload bridge 存在时先显示第一版真实 loading/progress，然后显示真实 Typst SVG preview；没有 bridge 的普通测试环境仍保留 scaffold fallback。这个 fallback 只能用于测试 UI contract，不能作为产品运行时的首屏加载占位。真实启动、打开项目、provider 初始化、资源/字体/包加载和 first render pending 应显示明确 loading/progress/skeleton 状态，并禁用 Document 点击/键盘编辑/source lens，直到第一版真实编译结果或明确错误状态出现。

当前 docs 已经吸收了 Codex 会话 `019f25f8-78d4-7342-b575-6a27b8532e24` 的详细记录。该会话中的重要结论是: Tylina 最终要靠 Tinymist/Typst-style source/doc provider，而不是 SVG 文本或测试 provider。

## 旧 typst.ts 原型已经验证过什么

`local/typst.ts` 的 `tylina` 分支验证过:

- typst.ts browser wasm compiler 可以编译 Typst source。
- typst.ts renderer 可以把 vector artifact 渲染为 SVG。
- 可以读取 page metadata。
- 可以收集 page-space coordinate、page offset、page size。
- 可以记录 source revision 和 render generation。
- 编译失败时可以保留上一版成功 SVG。
- stale render 可以阻止旧预览映射到新坏源码。
- 非文本图形点击可以拿到 rendered bound，并显示轻量 outline。

这些是参考经验，不代表当前独立仓库已经具备。

## 旧原型明确否定了什么

旧原型曾经尝试过从渲染文本映射回源码，但已经 revert。

原因:

- SVG 文本不是 Typst source。
- SVG `data-span`、debug span 或 renderer path 目前也不能直接当成普通文本 caret/source range 的完成方案。
- 重复文本、宏、show rule、数学、包输出都会让可见文本和源码失去一一对应关系。
- 普通文本 caret 需要 glyph/span offset 级别的信息。
- 这类能力应该来自 Typst/Tinymist-aware provider。

所以当前仓库不能复活这条路。

## 当前下一步需要补什么

按优先级:

1. 继续补复杂结构和粗 range 的 click-to-source/caret/selection 验证；shape、block math、figure body、跨源码行 source range、第一版 figure caption -> figure call selection ladder fixture 和 showybox/CeTZ/cetz-plot/Lilaq/Fletcher/Theorion/Touying package source mapping 已完成，下一步应覆盖更多跨元素 range。
2. 补空标题、空列表、空术语项、连续空段落等 preview anchor / 占位 span 机制，并用真实渲染验证 caret 高度、位置、退化和移动。
3. 补 Typst 内置 marker 的 Document 写作语义、`$` / `#` / `@` 自动 trigger lens、`<label>` chip/lens 和带 trailing label 的整体 source range，优先复用 Tinymist/Typst source context、completion、hover、diagnostics 和 on-enter 语义。
4. 重新定义并验证第三方包 Level 0-3 标准，把 CeTZ、Fletcher、theorem/theorion、Touying 等复杂结构拆成真实 Document target、selection ladder、lens/Source fallback、commit/undo 和错误恢复验收，而不是继续累积“能编译小样例”的勾选。
5. 补 raw/code block surface 和 show-rule/package raw block fixture: 普通 fenced block、Codly、Zebraw、mmdr/Mermaid 都要覆盖。
6. 补 Source/Split 滚动同步和更完整的源码编辑体验。
7. 在当前最小 Document mode 输入切片、第一版 draft/committed source 和 source lens live draft 上继续补真实平台 IME/composition 全路径、Source/Split 草稿边界、更完整 source lens positioning/复杂块 fallback、selection/scroll 和错误恢复。
8. 继续整理 packaged sidecar/native、完整多文件 workspace UX、资源/包路径和 completion/hover/diagnostic hover/code action 流程。

这些项可以协同推进，但验收时不能互相冒充: 真实渲染不等于 source mapping 成立，测试 provider 也不等于真实 click-to-source 成立；能在 source 里插入 marker 不等于 Document mode 的 caret、anchor、Backspace 和 lens 体验成立。

## 什么不能算完成

以下情况不能算完成:

- 只用 scaffold preview 展示了文本。
- 测试 provider 返回了假 range。
- 从 SVG textContent 匹配到了源码。
- 从 SVG debug span / `data-span` 得到未验证的范围后宣称普通文本 caret 完成。
- 点击旧预览时映射到了当前坏源码。
- 有了普通字符/Enter/Backspace 后，就宣称完整 Document mode 写作体验已经完成。
- 没有真实窗口、浏览器截图或等价渲染查看，就宣称 UX 已完成。
- 只是把 `cargo run` 换成已构建二进制，或缓存一次性子进程结果，就宣称实时/增量编译完成。

## 当前建议

后续 goal 不要绕过 source mapping 去做假的 inline typing UI。当前最小 source/doc/input 链路已经成立，下一步可以一边补真实 provider 覆盖，一边扩展 Document mode 输入纵向切片，继续暴露 draft、history、真实平台 IME、selection、scroll 和错误恢复缺口:

```text
rendered page coordinate
  -> Typst/Tinymist-aware backend
  -> source range
  -> UI caret/selection/source lens
```

这条链路成立后，再推进 Typora-like 输入体验。
