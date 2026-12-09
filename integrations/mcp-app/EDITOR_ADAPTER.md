# Shared editor adapter: implementation gates

The MCP Apps preview uses the existing Tylina document command gateway. The
longer-term editor is **the same Document-first editor**, not a second editor,
a source-only approximation, or the existing embedding page inside a nested
iframe. This is a staged design, not a claim that the remaining steps work.

## 1. Make the shared embedding controller independent of its carrier

The carrier-neutral controller is now extracted. The code has a clear boundary:

- `packages/embed/src/index.ts` creates an HTTP(S) iframe and a MessageChannel.
- `apps/web/src/embed.ts` retains the parent-origin/MessagePort handshake and
  translates RPC messages into typed editor operations.
- `apps/web/src/embedded-editor.ts` owns the editor session independently of
  its carrier: it decodes `EmbeddedWorkspace`, creates
  `createCallbackWorkspaceDatabase` and `createBrowserHost`, uses
  `mountEditorWindow` and the shared toolbar, and serializes workspace
  replacement/refresh.
- `packages/browser-host/src/remote-runtime.ts` adapts an `EmbeddedRuntime`
  to compiler, semantic edit and LSP contracts.
- `packages/node-runtime/src/embedding.ts` implements
  `createNativeEmbeddingRuntime`. Its compiler/command channels forcibly
  disable workspace disk reads; the caller supplies the virtual bytes.

The internal `createEmbeddedEditor` owner takes actual DOM elements, a
keyboard target, and typed carrier callbacks instead of `window.parent` or
a peer. The existing iframe wrapper remains its production carrier. An
ordinary browser fixture mounts it directly with versioned, in-memory host
persistence and the real WASM runtime. The MCP App View is the next carrier
to implement, mounting in the host-owned App sandbox. The public
`createTylinaEditor` / SDK types and the DSH integration are unchanged.

Use the existing callback workspace database, editor lifecycle, and Undo/Redo
rather than a new state machine for source editing. Configure
`workspaceNavigation: false`; the workspace is chosen by the tool/server, not
inferred by the View. Disable the built-in Agent conversation and unexpected
network-backed features; the MCP host owns the conversation. An Agent button
must not send a prompt or disclose content automatically.

**Acceptance:** the direct-mount browser fixture
(`apps/web/tests/browser/embedding-direct.pw.ts`) checks the shared
Document/Source surfaces without an internal iframe, visual and source edits
with shared Undo/Redo, host-owned Agent navigation, versioned save failure
retaining local text, retry, pending-save cancellation, and worker cleanup. Preserve the original iframe
embedding, DSH adapter, and current MCP preview regressions. A direct ordinary
browser mount is not yet a packaged MCP View or proof of host CSP support.

## 2. Prove the carrier and runtime separately

The MCP View is one HTML resource; the current Web build is not. It emits
hashed entry chunks, CSS, worker assets, Monaco resources, help, and WASM. The
MCP Apps build must have a dedicated asset manifest and account for each
runtime dependency and license. It cannot assume same-origin HTTP asset
loading, a persistent browser database, or a worker URL is allowed. The View
should not load editor assets from an external site or hide an entire Web
application in a second iframe.

Start with the native compiler/semantic edit runtime and a minimal permitted
shared-editor bundle. Keep the exact workspace-byte limits and canonical path
validation of the existing embedding host. Do not expose a generic RPC that
blindly forwards an arbitrary SidecarRequest or LSP message. Define an explicit
MCP app-only request vocabulary, validate each channel, method, payload and
session independently, bound sizes/concurrency, associate the runtime with the
selected workspace, and propagate cancellation. The compiler receives virtual
workspace bytes, never grants native workspace access from View input.
LSP notifications need an explicit bounded delivery contract (for example,
ordered cursor-based batches and reset on overflow); app server notifications
are not assumed to be forwarded to the View by every host. A host without a
required capability must show a capability-specific explanation and retain the
current preview.

**Acceptance:** a standalone synthetic fixture is compiled and semantically
edited using the shared runtime from a single sandboxed App View, no external
UI asset fetches, no nested iframe, and no read/write of other workspaces.
Tests cover resource sizing, non-admitted paths, cancellation, stale sessions,
LSP reset/ordering, dependency resolution and cleanup. Verify the actual host
CSP and asset/response size budget before calling it supported.

## 3. Establish a single edit authority before allowing writes

`openTylinaWorkspace` currently exposes selected read/compile/export commands,
not a versioned arbitrary-source write endpoint. An existing editor connection
may expose unsaved state and `io.tylina/sourceRevision`; the standalone SDK
0.15.2 preview returns no source-revision metadata in the verified fixture.
The preview's optional sourceRevision comparison is therefore not a durable
write precondition or proof that two standalone renders are one snapshot.

Introduce a scoped, opaque storage revision for the authoritative workspace.
Do not substitute the UI cursor, page number, timestamp, render validity, or
a digest computed only before an unrelated file write. A check-then-unconditional
write cannot prevent concurrent edits.

For the first editable MVP, hold a local draft in the callback workspace
database, with a draft revision separate from the authoritative storage
revision. A visual edit or direct source edit updates only this draft. Use an
explicit user-initiated Save/Apply action to propose the changed source,
explicit removals (never assume that omitted files were deleted), and the
original authoritative revision to a version-aware workspace owner. The
owner checks the session and revision within the same write transaction and
returns an acknowledged new revision only after the write actually succeeds.
No direct file write path is exposed merely because the app tool is marked
`visibility: ['app']`; visibility is a presentation hint, not authentication
or user consent.

Prefer the existing live editor's canonical repository/transaction boundary
for the first writable adapter: all View, Agent and native editor mutations
must share this owner. Keep standalone disk mode preview/draft-only until an
explicit versioned persistence contract can detect or safely handle external
writers. Never implement racing standalone writes by checking a hash and
then calling `writeFile`. When an apply or refresh conflicts, preserve local
draft/Undo state, offer the newer source for review, and do not automatically
overwrite or retry against a new revision.

**Acceptance:** unsaved edits never touch persistent bytes; user Apply applies
only the admitted revision; an external edit between editing and Apply
rejects the stale transaction and keeps **both** the newer authoritative
snapshot and the draft. Test malformed/stale/duplicate calls, lost
acknowledgments, main-document changes, reconnect, and disposal. Agent-context
sharing is explicit and contains only the selected information. Legacy
`tylina` commands and preview/export keep working independently.

## 4. Host acceptance is distinct from server acceptance

`tests/codex-app-server.test.mjs` is an opt-in acceptance test against a real
local Codex AppServer process and a separate official AppBridge browser host.
It starts an ephemeral thread with a synthetic workspace, confirms discoverable
UI metadata, reads the UI HTML over AppServer, mounts that returned HTML in
the reference host, and routes in-view tool actions over AppServer. It does
not start inference, use the account, read private files, or change the
installed Codex configuration.

This validates AppServer resource/tool transport and the reference bridge,
not the graphical Codex Desktop client's resource selection, sandbox, chrome,
or clipboard/keyboard behavior. Desktop UI acceptance still requires a
separate test with an opted-in synthetic project and explicit user actions;
other hosts need their own tests. In particular, verify the host's resource
origin scoping, app-only visibility, cancellation, style/locale changes and
display modes, and any user-mediated download and model-context facilities.
