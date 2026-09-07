# Web 实施计划的历史快照

状态：历史快照，非当前契约或发布清单。
整理日期：2026-09-08；原计划首次提交于 2026-09-05（`f7516ab2`）。
来源：主仓库提交 `04c303fa` 的 `docs/plans/web-version.md`。

## 归档原因与去向

原计划同时承担架构约定、实施进度、验证历史与发布说明，已出现过时的依赖版本引用。
下文原样保留整理时的内容；勾选项与版本号仅代表旧记录，没有在本次整理中重新验收。
这次归档不表示 Web 工作完成，也不将未勾选项目判定为尚未实现。

14 项未勾选里程碑的剩余范围已归入 [当前任务](../../agents/todos.md)：
交互、恢复、导出、语言工具、菜单、构建、Git、缓存与宿主验收见“Web 与宿主验收”；
浏览器 AI 和 DSH 的剩余工作合并到“当前已授权：统一 Agent 接口”。
当前行为以 [架构契约](../../agents/architecture.md)、
[产品契约](../../agents/product-design.md) 和 [MCP 契约](../../agents/mcp-tools.md) 为准。
实际发布能力必须核对对应版本的 release 与产物，不能从任务勾选状态推断。

## 原始记录

# Web version

The web product shares Tylina's Document-first renderer, canonical source repository,
history, IME, lenses, semantic editing tools, and incremental preview with Electron.
Compilation and language queries run locally in Web Workers through WASM. Core editing
and workspace behavior come first. The user has also included browser-appropriate AI
and a deepseek-harness plugin in the required deliverables. Native terminal processes
remain host capabilities rather than browser processes.
The deliverables include both an embeddable editor and a standalone Tylina website.
The editor must mount into an arbitrary host element, accept a workspace, expose
source/resource snapshots and save callbacks, and release workers/listeners on disposal.
Platform integrations (including the deepseek-harness plugin) consume this boundary;
they must not fork the editor or require the standalone website's navigation/storage.
Embeddings can select either a client WASM Worker or a Node server running the native
binary. Both adapters implement the same protocol and session lifecycle; native paths
remain server-owned, and the editor uses portable workspace identities.

## Boundaries

- Rust document intelligence and its query protocol are shared by the native CLI and WASM.
  Browser fonts, package bytes, and workspace bytes are explicit inputs; no host filesystem.
- The TypeScript provider owns protocol validation and UTF-8/UTF-16 conversion independently
  of transport. Electron owns processes; Web owns Worker lifecycle and request correlation.
- Workspace URLs identify local browser drafts, selected local workspaces, or remote origins
  separately from their editable source snapshot. Main file, active file, view mode and page
  are explicit navigation state; opening a link never silently overwrites local edits.
- Git providers own remote refs, authentication and synchronization. Browser Git writes use
  the remote service directly where supported; Electron can also operate on a local checkout.
  Credentials remain outside workspace files, history, exported archives and shared URLs.
- Shared editor UI consumes typed host capabilities. Browser persistence, pickers, downloads,
  clipboard, menus, and presentation windows belong to the Web host.
- Canonical edits remain synchronous while Worker compilation coalesces revisions. Source
  revision and preview generation checks remain shared and unchanged in meaning.
- Browser font and package downloads are cached, bounded, and demand driven. Compilation
  discovers dependencies through the real world/registry, never source pattern matching.

## Implementation and acceptance

- [x] Consolidate Labels into the Bibliography sidebar with a remembered header view switch.
  Keep four labelled Web dock entries, real provider navigation and keyboard focus.
- [x] Redesign Git around compact change review, staging, commit and sync controls.
  Share the History surface for automatic edit snapshots and real Git commit history;
  support commit metadata, parent comparisons and individual file differences after push.
- [x] Add a top-right Download entry for PDF, complete source/resource ZIP and existing export formats,
  sharing the existing commands and preserving editing focus and selections.

- [x] Extract reusable Rust query runtime and build the existing semantics for WASM.
  Verify native CLI tests and real WASM compilation, mapping, source plans, invalid source,
  incremental frames, workspace changes, fonts, and packages.
- [x] Integrate the fetched upstream Tinymist main (`766f1ec0`, 0.15.6-rc1), preserving
  the existing cursor-mapping and byte-image fixes. Pin the shared native/WASM dependency.
- [x] Extract platform-neutral provider and implement the Worker transport.
  Verify UTF-16/UTF-8 boundaries, concurrent requests, disposal, crashes, and revision ordering.
- [x] Share renderer and contracts; add an independently buildable `apps/web` host.
  Real browser checks cover Document input, Source undo/redo, refresh recovery and delayed fonts.
- [x] Expose a typed embedding with instance-owned runtime and host persistence callbacks.
  Verify two simultaneous instances, CSS/theme isolation, storage denial, Unicode resources,
  failed saves and retry, workspace switching, and disposal of real Workers.
- [x] Admit versioned host refresh through the existing external-edit and conflict boundary.
  Verify stale snapshots and pending-save ordering, stable real Monaco instances, unsaved-input
  protection, atomic source/resource Undo and prior native input history across BOM/LF/CRLF changes.
- [ ] Complete the remaining interaction acceptance.
  Verify Lens, selection, undo/redo, IME, and stale preview across hosts.
  Resolve the intermittent missing input after repeated Document navigation; passing reruns alone
  do not establish a fix. Keep receipt-delay coverage and bounded focus/input traces for failures.
- [x] Preserve selection-to-Lens input through mapping, mounting and native focus transfer.
  Keep pending text, deletion, navigation and local history in one FIFO; retain bridge IME ownership
  until confirmation, and prevent nested Monaco composition from also reaching Document.
  Verify exact commits and canonical Undo with real WASM and Electron Document/Split.
- [x] Implement browser Drafts, recents, files/folders/resources, durable storage,
  file/directory/ZIP imports, ZIP downloads, and browser menus.
  Verify refresh recovery, multiple files, binary preservation, and concurrent tab conflicts.
- [ ] Complete browser workspace recovery, resource management, history and templates.
  Fault-injected write failures preserve current source for ZIP recovery.
  Verify storage eviction and reinitialization without overwriting working copies.
- [x] Gate browser editor mounting on a successful initial workspace/session read.
  Recover initial storage denial and blocked upgrades through localized, keyboard-accessible retry,
  preserving existing source and URL. Bound hung opens and dispose abandoned upgrades/connections.
  Retry failed history connections and writes in the shared History window; never label read failure
  as empty history. Verify actual IndexedDB transactions, production WASM and Electron history.
- [x] Reconcile Agent write receipts with canonical mixed-line-ending admission.
  Share the editor's per-file line-ending rule before transaction writes; return the admitted bytes'
  SHA-256 and a normalization flag. Preserve exact stale/concurrent-write checks and binary resources.
  Real WASM and Electron verify BOM, mixed CR/LF/CRLF, canonical receipts, equivalent refresh and Undo/Redo;
  both installed Harness bundles verify the original mixed-ending write after detaching their editor.
- [x] Preserve initial opening and lazy materialization of imported mixed-line-ending text.
  The pinned canonical Monaco buffer retains raw BOM/CR/LF/CRLF, exact UTF-16 offsets and native history.
  Joined CRLF boundaries keep line events, decorations and Undo ranges consistent.
  Real imported files and ZIP chapters verify editing, file switches, reload, compilation and exact ZIP bytes;
  the release Electron window verifies initial loading, editing, Undo and unchanged disk bytes after reload.
- [x] Share Version History, actual compiled Visual Diff and atomic restore with Desktop.
  Browser versions use a bounded, deduplicated IndexedDB store; callback embeddings keep
  instance-local history. Verify concurrent writes/pruning, aborted transactions, reload,
  restore checkpoints, Undo, narrow layouts and focus in Chromium and Electron.
- [x] Share the template library and full-directory initialization with Desktop.
  Verify bundled Slides and scenarios, exact-version Universe archives, real WASM compilation,
  favorites, downloads, narrow/dark layouts, cancellation, invalid archives and focus restoration.
- [x] Complete custom font import, real Typst sample previews, undoable preamble settings,
  resource deletion, reload and ZIP preservation. Reject malformed fonts before persistence.
- [x] Wire WASM Tinymist language queries, diagnostics, completion, navigation, and formatting.
  Real browser checks cover first completion, shared/imported fonts, Unicode resource URIs,
  transitive packages, byte-resource invalidation, and workspace switches.
- [ ] Complete exports and the remaining language-backed product tools and recovery workflows.
- [x] Connect quick PDF and the shared Export Tool to browser downloads. Verify actual PDF,
  selected-page PNG, multi-page SVG ZIP, text/Query/HTML/Markdown/TeX output, synchronous source,
  page filenames, keyboard focus, light/dark and narrow layouts, and native export regression.
- [ ] Complete self-contained exports containing linked resources and generated conversion
  assets. Prove asset fidelity with real HTML/Markdown/TeX compilation before export parity is accepted.
- [x] Share Presenter mode with an isolated audience window and immutable compiled deck.
  Verify real PDFPC notes, synchronized physical pages, fullscreen, keyboard and nested-dialog
  focus, narrow layouts, popup denial, connection timeout, cancellation and native regression.
- [x] Connect shared editing commands to browser menus and clipboard. Verify Source formatting,
  copy/paste, undo/redo, Document context actions, Lens draft/focus preservation, nested narrow
  menus, preferences after reload, browser-reserved format shortcuts and native menu regression.
- [x] Format Document source through real Tinymist, preserve LF/CRLF and map the caret through
  Monaco minimal edits. Verify stale request rejection and one-step undo/redo in Web and Electron.
- [x] Insert complete templates into the current Document or captured Source selection through
  provider-validated includes, isolated directories and shared history. Verify real Slides,
  cancellation, narrow layouts, Web reload, and native file save/refresh/undo/redo.
- [x] Expose the shared Import Content tool in Web and embeddings.
  Verify actual HTML, Markdown, TeX, MathML, Typst and plain-text conversion and compilation,
  captured Source insertion, exact Undo/Redo and reload, file inputs and real browser clipboard reads.
  Preserve exact paste-event representations without a second browser permission request;
  native hosts retain their system clipboard formats. Verify narrow/dark layout, invalid-source
  feedback, focus containment and cancellation, plus real Electron clipboard, compilation and autosave.
  Reject oversized or invalid UTF-8 files without replacing input. Invalidate delayed file/clipboard
  reads on input, IME, tab and format changes; reject stale compiled candidates before debounce.
  Verify model races and real browser recovery with actual compilation and native clipboard insertion.
- [x] Publish the shared English and Chinese Help catalog as bounded, immutable, lazy assets.
  Open editable local editions through shared workspace loading and save protection; preserve
  notes, offline page changes and reload. Verify all twenty guides with real WASM PDF exports,
  narrow/dark menus, delayed and corrupt downloads, latest-navigation ordering, and isolated
  Help windows in embeddings. Correct the native Help entry to retain unsaved files after a
  real filesystem failure. Keep both Split surfaces visible across narrow/wide layouts, and
  prevent a new main file from scrolling to a stale Source mirror position during its first
  layout. Whole-application offline startup remains a separate milestone.
- [ ] Complete browser profiling tools through the real provider and UI.
  A menu entry alone does not establish feature parity.
- [ ] Match the desktop product menus and contextual controls, including template browsing,
  bundled Slides, template insertion, history, presentation and help. Keep the compact toolbar
  and preserve caret, selection, keyboard access and focus restoration across menu actions.
- [x] Mount the shared Document controls in the Web toolbar: Reset, Slides, Agent, History,
  Split and Sidebar use the same renderer state and actions as Electron. Retain native floating
  controls and preserve pointer/keyboard focus when Reset disappears. Center titles on the full
  window, keep narrow controls available, and save before the brand link returns to the website.
- [x] Share the application icon across desktop, the website and the embedding; provide
  a browser favicon and touch icon. Cancel preview pinch gestures at the native wheel boundary
  so document zoom cannot also change the browser or embedding host's scale.
- [ ] Add reproducible WASM/build commands, lazy loading, cache policy, size audit, and CI.
  Measure raw/compressed chunks, cold/warm loading, and responsive edits in a real browser.
  Cover demand-loaded built-in fonts, Chinese and math coverage, imported font files,
  cache invalidation, offline reuse, and actionable download failures.
- [ ] Run the relevant native Rust/provider/UI suites and Electron interaction checks to
  confirm the second host preserves desktop behavior. Document run/build/deploy instructions.
- [x] Add stable local-workspace and anonymous GitHub URLs, explicit main/active file selection,
  Document/Split/Slides views, refresh, browser back/forward and shared open/share controls.
  Resolve slash-containing refs through Git; retain local working copies and share pinned commits.
  Verify actual GitHub downloads, real compilation, source edits, migration and concurrent storage.
- [ ] Add physical-page URL navigation and additional remote Git providers. Complete symlink,
  submodule and LFS materialization; oversized or incomplete repositories currently fail explicitly.
  Add private-repository access with the authenticated Git workflow below.
- [x] Add an independent GitLab REST checkout adapter with nested namespaces, instance-scoped
  credentials, pinned refs, bounded pagination/downloads and exact blob/subtree verification.
  Compare public checkout bytes and tree identity against native Git; verify browser HTTPS/CORS
  transport directly without a proxy.
- [x] Add an explicit repository platform selector, including GitHub and GitLab instance origins.
  Preserve provider, site, repository, ref, main and active file in portable links;
  keep local workspace identities distinct. Verify anonymous GitLab opens, local edits/commits,
  refresh recovery, branch working copies and shared commit history through the real compiler.
  Explicit main/ref options override a pasted workspace link without changing its other selections.
- [ ] Add GitLab account connections and authenticated synchronization. Preserve exact local Git
  history and review remote changes before applying them; verify against each supported provider.
  The GitLab working copy currently exposes local commits, remote history and branch navigation,
  with host capabilities withholding unsupported account/pull/push controls.
- [x] Add shared Git sidebar, exact-file staging, readonly source/binary comparison and offline
  commits. Preserve BOM/resources, post-staging edits, commit-message drafts and focus.
  Verify real Git object identities, IndexedDB v2 migration, atomic writes and tab conflicts.
- [x] Add GitHub token connection, private object reads and non-force push with object checks.
  Verify the browser flow against a GitHub HTTP boundary backed by real Git, including remote
  divergence, lost push responses, credential isolation and updated pinned share links.
- [x] Add browser branch selection, reviewed pulls, worker three-way merge and explicit conflict
  choices/manual drafts. Preserve pending local commits, concurrent input, BOM/resources and
  deliberate main-file deletion; verify real Git ancestry, merge pushes, browser migration and focus.
- [ ] Add native Git through the shared host contract, local branch creation and publishing new
  repositories. Verify authenticated synchronization against an actual GitHub repository and
  Electron workflows with actual local repositories; HTTP fixtures do not prove online deployment.
- [x] Publish the application at `https://tylina.github.io/app/`, preserving the root homepage
  as the product introduction and entry page, plus existing download/docs routes.
  The website pins a compiled release by revision, byte count and SHA-256. Verify public
  asset paths, continuous editing, selection replacement, navigation, ZIP fidelity, direct
  reload, actual GitHub downloads, presenter notes and cross-origin SDK embedding.
  Core deployment and public repository acceptance run against the published build without request
  interception; Agent session checks use a controlled model provider with real workspace tools.
- [x] Retain two prior releases' hashed chunks, Skill objects and template archives at deployment.
  Verify every archive's bytes and checksum, reject immutable URL collisions and enforce a total
  size budget. In real windows, keep each old editor open while upgrading its HTTP server, then
  load a new source language, save edits and export a compiled PDF without navigation or reload.
- [ ] Complete offline cache upgrades and the namespace policy for unversioned static resources.
  Verify demand-loaded tools and resources across deployment changes and offline reuse.
- [ ] Implement browser AI through explicit host capabilities, with canonical source edits,
  user-visible tool activity, cancellation, and recoverable failures. Keep credentials and
  AI sessions outside document source and compiler state; verify the real inference path.
  Include user-configured API credentials (for example DeepSeek), a complete Agent conversation
  and tool loop, and the same document tools and Skills available in Electron.
- [x] Share the native Skill resource reader contract and publish the same text resources
  in Web builds. Verify all catalogued Skills against their original bytes and SHA-256;
  check in a real browser that document startup requests none and on-demand reads are cached.
- [x] Extract the shared document tool service, template metadata, parameter schemas and
  image transport. Verify native MCP registration, the release sidecar and real browser
  WASM semantics/rendering, including latest memory snapshots, include paths and SHA-256.
  Wire this foundation into the browser Agent and Harness adapters as part of AI integration.
- [x] Implement bounded browser model discovery, SSE transport and the tool loop, preserving
  reasoning across turns, cancellation and completed tool results after request/storage failures.
  Verify real cross-origin HTTP and SSE against deterministic model fixtures driving real WASM
  validation and PNG rendering. Keep live provider acceptance separate from deterministic regression tests.
- [x] Connect browser model settings and persistent conversations to the shared Agent UI.
  Verify canonical file reads/writes, real WASM validation/rendering, workspace PDF exports,
  exact Undo, explicit retry, cancellation during continued input, credential replacement,
  interrupted response recovery without replay, and narrow/dark keyboard focus.
  Real cross-origin HTTP fixtures verify the product flow; they do not prove live model inference.
  Complete usage and Harness binding before accepting full Agent parity.
- [x] Verify the published static site against a real DeepSeek API connection. Model discovery,
  streaming tool calls, canonical writes, WASM validation, PDF bytes, separate resource/source
  Undo and Redo, reload, conversation restoration and a second live turn pass with
  `deepseek-v4-flash`. The model runs at DeepSeek; the Agent and document tools run in the webpage.
  `apps/desktop/tests/integrations/web-live-agent.mjs` is an explicitly enabled paid acceptance check:
  supply `TYLINA_LIVE_API_KEY` in the process environment; optionally set `TYLINA_LIVE_URL` and
  `TYLINA_LIVE_MODEL`. It uses disposable browser storage and does not record traces, keys or request bodies.
  `TYLINA_LIVE_IMAGES=1` explicitly enables image input. The published site also passes with
  `deepseek-v4-flash-vision-exp`: real rendered PNGs reach the provider, the Agent describes the
  document image, and a restored second turn retains valid tool history and unchanged source.
- [x] Adopt the open-source AI SDK `ToolLoopAgent` for browser model/tool orchestration.
  Keep Tylina's bounded provider adapter, durable pre-execution checkpoints, sequential document
  transactions, interrupted-call receipts and final-compilation verification around the SDK.
  Existing stored transcripts remain readable without model requests; refresh restores the selected
  conversation even without credentials. History has a direct entry and spans workspace connections.
  API usage persists actual reported tokens and missing-report status, without estimating context or price.
  The migrated runtime passes live DeepSeek on the production build: real document edits, WASM compilation,
  PDF export, exact Undo/Redo and an automatically restored follow-up turn.
  [WebLLM](https://webllm.mlc.ai/docs/) instead runs model inference through browser hardware acceleration.
  Its model downloads and device requirements make it a separate optional direction, rather than
  a prerequisite for the default API-connected editor.
- [x] Integrate Pi 0.85.1 `AgentHarness` and `JsonlSessionRepo` with the shared browser Agent dock.
  Official supported DeepSeek V4 connections default to Pi for new conversations; users may select
  AI SDK before sending the first prompt. Existing sessions retain their original harness.
  Durable IndexedDB JSONL is authoritative; the shared transcript and actual reported usage are
  reconstructed offline without credentials, inference or tool replay. Model and effort controls
  use the same session settings. Controlled HTTP/SSE with real WASM verifies document edits,
  refresh, model changes, cancellation, provider failure and explicit interrupted-turn continuation.
- [x] Verify integrated Pi against live DeepSeek V4 Flash on the production browser build:
  real tool edits, WASM compilation, PDF export, exact Undo/Redo and restored follow-up conversation.
- [x] Verify live Pi vision and model changes: rendered PNG input reaches DeepSeek V4 Flash Vision;
  after reload, the same conversation switches to V4 Flash for a read-only follow-up without
  sending retained images to the text model or changing the source.
- [x] Publish the integrated Pi Web build and both refreshed dsh bundles at revision `b17eeafe7fc4`.
  The public `/app/` passes the deployment suite and the Pi dock workflow, including offline history,
  model/effort changes and model retirement. Both retained prior releases pass upgrade checks.
  Keep compaction and background lanes disabled until their product recovery contracts are verified.
- [x] Connect Agent template discovery, exact-version inspection and complete materialization
  to the same browser Gallery catalog and resolver. Share paths, UTF-8 evidence and conflict
  placement with Electron. Verify real bundled Slides and Universe archives, multi-turn use,
  preservation of existing files, identical-file checks, main switching, WASM compilation,
  cancellation, and reload. Keep package documentation outside the copied template directory.
- [x] Keep a recoverable, credential-free identity for removed model connections. Verify key
  removal, cross-tab invalidation, settings focus, restoring the original conversation after
  reload, and continuing with the configured available model when its old model was retired.
  Restore history without replaying inference or completed tool actions.
- [x] Offer DeepSeek V4 reasoning effort beside model selection in the existing composer controls.
  Persist the session choice and discovered model list, restore without inference, and verify actual SDK
  request bodies across tool steps, disabled thinking and model changes against the production browser build.
- [x] Package separate, self-contained deepseek-harness native and WASM bundles.
  Verify actual tarball installation, authenticated Harness loading, real compilation and formatting,
  saved Source edits, hide/reopen, refresh recovery and native process disposal.
- [ ] Complete deepseek-harness workspace/session and AI integration.
  Reuse the editor embedding and runtime protocols; verify loading, editing, saves, AI
  integration, session isolation, and disposal in the actual harness. Both bundles must include
  the Electron document Skills and MCP capabilities through the shared tool implementation.
- [x] Default the Harness editor to a resizable right panel beside the current conversation.
  Verify separate-window handoff, unsaved text after failed saves, blocked popups, focus, narrow layouts
  and session changes against both installed bundles. Share each current session's actual workspace,
  retain each project's main selection and transfer exclusive tools without cross-project writes.
  Window handoff recreates the editor; in-memory Undo remains specific to each editor instance.
- [x] Recover detached windows after the original Harness tab closes or reloads.
  Keep the document and its tools alive, return to the same conversation, preserve the chat draft
  when either window reloads, and recover the sidebar when the detached window closes.
  Blocked replacement tabs and rejected saves preserve the current editor and its unsaved source.
  Verify both actual installed bundles with real compilation, disk writes and exclusive tool registration.
- [x] Coordinate explicit tool reconnection during active calls.
  Stop new calls, revoke the old MCP capability and await actual tool completion and registration disposal
  before acknowledging release. Coalesce repeated reconnects; never replay cancelled or uncertain writes.
  Verify pending real saves and continued source input in both installed bundles, plus late registration,
  cancellation, closed-connection drainage and cleanup failure with actual WebSockets.
- [x] Expose an editor-scoped MCP connection without duplicating the ordinary Harness tool catalog.
  Verify both installed bundles through copied configuration: live reads/writes, real compilation, images,
  Skills, templates and endpoint revocation. Test both SDK protocol eras, cancellation and schema validation.
  Authenticate local Skill assets with the same-origin Harness session and retain content hash checks.
- [x] Separate document tool control from Agent conversation ownership. Embedded hosts can
  route the icon, menus and shortcut to their own conversation without creating a second Agent
  panel. Verify callback errors, workspace switching, independent instances and real WASM
  main-file changes and PDF exports. Harness routes the entry point to its bound session and
  retains document tools while hidden; standalone browser drafts retain their own Agent.
- [x] Bind both installed bundles to actual Harness projects and their ordinary Agent sessions.
  Verify explicit main selection, host project names, versioned disk saves, external changes with
  exact Undo/Redo, scoped document/file tools and real image attachments while the editor is hidden.
  Share native filesystem publication, Skill resources, executable discovery and uv management
  with Desktop. Verify real system uv, pending authoring instructions, reload and process disposal.
  Opening alone does not start inference; broader session recovery remains part of the unchecked milestone.
- [x] Exercise the installed Harness Agent loop through a deterministic streaming model adapter.
  Verify six actual model requests carrying the shared catalog, version-checked source edits,
  real compilation, workspace PDF publication and durable image receipts in both bundles.
  Replace the real Session message surface as compaction does, then repeat the complete turn;
  authoring instructions must be present exactly once in the current model context.
  This verifies the actual loop and tools, not live provider inference or a summarizer's output.
- [x] Verify the Harness adapter's shared tool schemas, scoped registration, image attachment
  admission and authenticated editor transport against the released registry and real sockets.
  Check exclusive session ownership, cancellation, late disposal and disconnection without replay.
  These transport checks complement the installed workspace acceptance above.

Complete required product flows before the optimization pass. Then benchmark cold/warm Web
startup, package/font loading, Worker compilation, large-document editing and navigation.
Use browser traces and repeatable p50/p95 measurements to investigate long tasks, blocked
input, worker failures and recovery; use the matching Electron suites for shared changes.

## Reference evidence

`vendor/tinymist` is pinned at `213973e4`,
including upstream main `766f1ec0`, the existing Tylina cursor/image fixes, and the
Web registry, resource publication, virtual URI, VFS revision and memory export fixes.
`local/tinymist` is only the research checkout.
`local/tinymist-wasm` is at `58267d488970b72fb2bfaaac8f34573a2f3549a8`; its web
bridge demonstrates a passive language-server driver, queued events, and JS transport.
`local/tyraria` demonstrates Worker/VFS/registry coordination and currently eagerly loads
large font assets. Its GPL source is research only; Tylina adapters are authored here.
Native and WASM builds use the same pinned Tinymist submodule. Optional `local/` checkouts remain research inputs.

Product entry references: [Typst](https://typst.app/) separates the public product site
from browser editing, and [VS Code for the Web](https://code.visualstudio.com/docs/remote/vscode-web)
provides local and remote workspace entry points. Tylina keeps its document-first editor
under `/app/`; these references inform navigation without replacing the existing visual identity.

The browser model transport follows the official [DeepSeek streaming API](https://api-docs.deepseek.com/api/create-chat-completion),
[thinking/tool continuation rules](https://api-docs.deepseek.com/guides/thinking_mode/) and
[vision input contract](https://api-docs.deepseek.com/guides/vision/).
Model IDs come from the authenticated catalog. Image delivery is explicit; text connections
do not receive image bytes or pretend to inspect them. The local HTTP fixture proves the
browser transport and actual WASM tool loop, not live inference with a user API key.
