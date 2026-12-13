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

### Reproducible synthetic packaging probe

The first packaging probe is intentionally **test-only**. It mounts
`createEmbeddedEditor` directly in an opaque reference AppBridge sandbox, with
the real native compiler and shared visual Document input. It admits exactly
two fixed synthetic fixtures and their exact permitted source edits;
there is no selected workspace, arbitrary source, model inference or access to
user files. The draft save is a versioned in-memory callback; the research-note
fixture can explicitly commit to a disposable file owned by the test server.
Both ordinary MCP stdio and an isolated actual Codex AppServer use
`resources/read` / tool calls to the separate synthetic server, then route the
same visual and plain-source edits through the official browser bridge. The
test checks exact resource identity, single iframe, updated native render, updated source draft,
no external requests, and rejection of non-fixture source/disk-mode requests.

The ordinary Web assets are not a deployable MCP App: the full distribution is
about 500 MiB, and a naive one-file JS/CSS resource was about 22 MB, which
exceeded the pinned MCP SDK's default 10 MiB stdio read buffer. The probe
compresses fixed bundled JS and CSS with gzip/base64, decompresses them in the
View using `DecompressionStream`, and mounts the module inline. This keeps the
test HTML below its 9 MiB budget without raising the client buffer. On the
verified macOS arm64 build, the resource is approximately 8.85 MB (8.44 MiB).
A blob module import was unsuitable because its non-hierarchical
`import.meta.url` broke relative URL resolution.

The dedicated Vite configuration (`apps/web/vite.mcp-editor-probe.config.ts`)
omits the local compiler/help fallback and stubs MathLive: inline dynamic
imports otherwise eagerly initialize the optional visual-math implementation,
which tries to post to the invalid origin `null` in an opaque sandbox. A source
pane trial mounted Monaco but its worker fallback produced a page error.
The probe therefore explicitly substitutes a labeled native textarea for the
Monaco source pane in its dedicated Vite configuration. It uses the *same*
shared repository's Monaco text model and its public edit operation API, with
no worker, CSP relaxation or nested iframe. The integration test opens Split
after a visual edit, verifies the textarea sees the very same source, makes
one exact source edit and verifies the native visual render and in-memory draft.
It also selects a word using the browser's native keyboard selection, sends a
Chromium IME composition/update/commit sequence, checks that the intermediate
composition stays local, and verifies one shared undo and redo roundtrip in
both the source control and native render. The native textarea uses
composition events and grouped model undo stops, without replacing text
while its model is current; inactive source follows the visual range without
taking focus.
The fallback is a deliberately limited synthetic test component, not a new
production editor or a claim that Monaco's view works in the host. A small
pure edit-range unit test runs in ordinary CI; the browser/native regression
is still opt-in. No LSP, semantic highlighting, source tooling, selection
synchronization beyond the tested range replacement, OS-native IME coverage,
advanced history selection restoration, or full keyboard accessibility
acceptance is claimed. Math, advanced document tools, worker assets, arbitrary workspaces,
and durable persistence remain outside the probe. The real, non-probe editor
and normal preview server are unchanged. The probe CSP blocks JavaScript
eval without granting unsafe-eval; optional Zod JIT and protobuf Node module
capability checks attempt eval and are blocked, while rendering and editing
still succeed. The test permits only those blocked eval events, not any other
CSP violations. Eliminating these optional dependency probes is a production
acceptance gate.

The second, user-centered acceptance fixture is a synthetic research note. The
test host supplies its exact initial Typst source as the tool argument and
the result delivers it through the official AppBridge. The note contains
a constant-velocity formula and a clearly synthetic `example.org` citation;
there is no web retrieval or model inference. A user edits an observation
manually, requests a deterministic simulated revision and sees its full
source before applying. Preview reads the live editor snapshot and does not
flush it to storage; the test pauses the draft store and verifies Preview still
works without persisting the human edit. The stale-proposal case makes a second manual change
before Apply: the opaque draft revision and exact source must still match,
otherwise the proposal is rejected. A fresh explicit Apply sends the admitted
proposal to the test owner, which serializes the revision check and publishes
to a single scratch file before acknowledging. The editor then reconciles the
draft with the shared versioned refresh API. Tests independently read exact
bytes before and after Apply and verify the updated source, formula, citation
and native SVG, via both regular MCP stdio and isolated Codex AppServer. All
fixture variants are allowlisted; these tools are registered only by the test
server. The probe uses a versioned, content-addressed UI URI separate from the
preview; the tests check the descriptor, served HTML and mounted editor. An
AppServer test also drops the successful Apply reply and checks that the View
reads the owner and reconciles the same commit without sending a second write.
These are not authorization controls for an actual user workspace.
This is simulated host behavior, not live agent retrieval or a production
write endpoint. Real hosts must own retrieval and proposal generation;
Tylina should not independently fetch cited pages.

Run from a source checkout with the pinned submodules, root pnpm dependencies,
and the existing Web WASM/generated runtime prerequisites prepared:

```sh
(cd integrations/mcp-app && npm ci)
pnpm --filter @tylina/web exec tsc -p tsconfig.mcp-editor-probe.json
pnpm --filter @tylina/web exec vite build --config vite.mcp-editor-probe.config.ts
node integrations/mcp-app/experimental/pack-editor-probe.mjs
cd integrations/mcp-app
TYLINA_TEST_SHARED_EDITOR_PROBE=1 TYLINA_TEST_CODEX_APP_SERVER=1 npm test
```

Codex is optional: omit `TYLINA_TEST_CODEX_APP_SERVER` to run only the regular
MCP stdio path. Playwright Chromium must be installed as for the ordinary tests.
The fixture uses the published SDK/native package, and the temporary browser
and Codex configurations do not touch the user's settings. The experimental
output and server are excluded from `npm pack` and are not registered in the
normal MCP endpoint. Existing CI remains lightweight (preview integration and pure edit-range
unit test); an independent Web test job would need the pinned submodules and large
generated native/WASM assets, so the packaged probe remains explicitly opt-in.

Before shipping actual editor UI, establish the feature-specific asset/license
manifest and size budget, eliminate optional dependency side effects without
test stubs, verify strict host CSP support for the compressed inline module,
local font/render assets and worker lifecycle, implement bounded typed native
runtime calls and LSP notification delivery, and establish the write authority
below. The actual Codex graphical Desktop client was not opened in this test;
the Codex AppServer transport and official reference browser are separate
pieces of evidence. Other MCP hosts' resource size and CSP support remain
unknown.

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
Only then reconcile the editor using the owner's acknowledged snapshot.
`refreshWorkspace()` does not persist the snapshot and calling it is not a write
receipt. `flush()` calls the configured save owner, so do not invoke it from
Preview on any disk-backed carrier.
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

### Owner-side reviews do not hold an MCP request open

The internal `createTypstReviewSession` prototype separates the submission/status
surface from the trusted editor review surface. On enqueue the caller gets a
pending ID, not a save receipt. The editor retains the immutable preview and the
versioned owner transaction. A cancelled submission transport after enqueue does
not cancel that review; revoking the authenticated connection generation does.
The trusted editor can approve or decline once, and status polling never applies
an edit. Reviews expire after ten minutes; an applied-but-unsaved receipt is not
a signal to replay Apply.

Editor-owner tests advance the clock past the renderer and loopback deadlines
and verify exact temporary-file bytes, one Apply with Undo, and no writes for
stale, expired, declined or revoked reviews. This queue is not wired into the
Desktop renderer or MCP transport and is not a graphical-host acceptance test.

The source-built Desktop host connects this review to the existing authenticated
loopback connection through the narrow `request-edit-review` and `get-edit-review`
control operations. The renderer receives an opaque generation ID, not the
connection's bearer token. Main emits an independent generation revocation after
a returned request; the editor drops that generation's pending item and receipt
state. A replacement connection cannot access the previous proposal. An incoming
proposal shows a notice without taking editor focus; the person opens the exact
source diff and can decline or apply it in Tylina. An apply uses the editor's
ordinary workspace persistence and history, not a direct remote file writer.

In a built source checkout, run `TYLINA_TEST_REVIEWED_EDIT=1 node
apps/desktop/tests/integrations/electron-external-connection.mjs` with the normal
local Tinymist runtime prepared. The fixture uses a real Electron editor, an
exported isolated grant, and a synthetic workspace; it covers idle revocation,
a fresh connection, explicit approval, CRLF, Undo, and stale-review rejection.
The Desktop gateway exposes `review.source`, `review.propose` and
`review.status`. The production `--connection` wrapper advertises the additive
`tylina_review_source`, `tylina_propose_edit`, and `tylina_review_status` MCP
tools only if the downstream gateway advertises all three commands. A local
disk or legacy endpoint retains preview and does not gain these tools. The
Electron integration harness runs these reviewed operations through both stdio
hops, while the user decision remains in the real Tylina editor. This does
not verify the graphical Codex host or ship the editable MCP App View.

### Connected editor View acceptance, synthetic-only

The opt-in connected fixture exercises the real embedded Tylina visual editor
and the real Desktop document owner together. The opener returns only the
fixture identity and no source. An app-routed, bounded hydration operation reads
the unsaved owner snapshot and returns the admitted synthetic text in tool-result
`_meta`, not in `content` or `structuredContent`. This is a result-envelope check
in the tested host, not a claim that every MCP host treats metadata identically
or that metadata is hidden from the host. The View does not update model context.
The compiler still admits fixed synthetic variants only; arbitrary documents,
imports, and production assets are not enabled by this test.

Build the dedicated experimental editor resource first, then run the Desktop
acceptance with both `TYLINA_TEST_REVIEWED_EDIT=1` and
`TYLINA_TEST_CONNECTED_VIEW=1`. Optionally use
`TYLINA_TEST_CONNECTED_VIEW_CODEX=1` for isolated Codex AppServer transport with
the same reference AppBridge sandbox. Neither mode operates the Codex Desktop
GUI or modifies an existing user project.
