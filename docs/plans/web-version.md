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
- Shared editor UI consumes typed host capabilities. Browser persistence, pickers, downloads,
  clipboard, menus, and presentation windows belong to the Web host.
- Canonical edits remain synchronous while Worker compilation coalesces revisions. Source
  revision and preview generation checks remain shared and unchanged in meaning.
- Browser font and package downloads are cached, bounded, and demand driven. Compilation
  discovers dependencies through the real world/registry, never source pattern matching.

## Implementation and acceptance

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
- [ ] Complete the remaining interaction acceptance.
  Verify Lens, selection, undo/redo, IME, and stale preview across hosts.
- [x] Implement browser Drafts, recents, files/folders/resources, durable storage,
  file/directory/ZIP imports, ZIP downloads, and browser menus.
  Verify refresh recovery, multiple files, binary preservation, and concurrent tab conflicts.
- [ ] Complete browser workspace recovery, resource management, history and templates.
  Fault-injected write failures preserve current source for ZIP recovery.
  Verify initial storage denial and history persistence/recovery.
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
- [ ] Match the desktop product menus and contextual controls, including template browsing,
  bundled Slides, template insertion, history, presentation and help. Keep the compact toolbar
  and preserve caret, selection, keyboard access and focus restoration across menu actions.
- [x] Share the application icon across desktop, the website and the embedding; provide
  a browser favicon and touch icon. Cancel preview pinch gestures at the native wheel boundary
  so document zoom cannot also change the browser or embedding host's scale.
- [ ] Add reproducible WASM/build commands, lazy loading, cache policy, size audit, and CI.
  Measure raw/compressed chunks, cold/warm loading, and responsive edits in a real browser.
  Cover demand-loaded built-in fonts, Chinese and math coverage, imported font files,
  cache invalidation, offline reuse, and actionable download failures.
- [ ] Run the relevant native Rust/provider/UI suites and Electron interaction checks to
  confirm the second host preserves desktop behavior. Document run/build/deploy instructions.
- [ ] Implement browser AI through explicit host capabilities, with canonical source edits,
  user-visible tool activity, cancellation, and recoverable failures. Keep credentials and
  AI sessions outside document source and compiler state; verify the real inference path.
- [ ] Deliver the deepseek-harness plugin with native server and client WASM configurations.
  Reuse the editor embedding and runtime protocols; verify loading, editing, saves, AI
  integration, session isolation, and disposal in the actual harness.

## Reference evidence

`vendor/tinymist` is pinned at `dff3f698bcb5d0f985233442194c025c1c008921`,
including upstream main `766f1ec0`, the existing Tylina cursor/image fixes, and the
Web registry, resource publication, virtual URI, and VFS revision fixes. `local/tinymist` is only the research checkout.
`local/tinymist-wasm` is at `58267d488970b72fb2bfaaac8f34573a2f3549a8`; its web
bridge demonstrates a passive language-server driver, queued events, and JS transport.
`local/tyraria` demonstrates Worker/VFS/registry coordination and currently eagerly loads
large font assets. Its GPL source is research only; Tylina adapters are authored here.
Native and WASM builds use the same pinned Tinymist submodule. Optional `local/` checkouts remain research inputs.
