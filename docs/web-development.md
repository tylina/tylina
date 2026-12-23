# Web development

The standalone Web application runs the shared editor with a real WASM compiler,
browser workspaces, Tinymist language services, GitHub/GitLab import, browser AI, and export.
It is statically hosted: document tools and agent orchestration run in the browser; model
requests go directly to the configured API provider. See the [architecture contract](agents/architecture.md)
for runtime boundaries and [current tasks](agents/todos.md) for outstanding acceptance work.

Tylina uses one pinned `vendor/tinymist` submodule for the native sidecar, native LSP, and
WebAssembly compiler. Changes to that dependency are committed and pushed to
`OrangeX4/tinymist:feat/tylina-web` before updating the parent repository pointer.

```sh
git submodule update --init --recursive
pnpm install --frozen-lockfile
rustup target add wasm32-unknown-unknown
cargo install wasm-pack --version 0.15.0 --locked
pnpm --filter @tylina/web dev
```

The Web development command rebuilds the current Rust/WASM runtime before Vite starts,
so the compiler response contract cannot silently lag behind the TypeScript client.
Run `pnpm prepare:web-runtime` directly when only the generated runtime is needed.
After preparing the runtime, run
`node --test packages/wasm-runtime/tests/compiler.test.mjs` for the direct WASM contract smoke.

Build the static application with `pnpm --filter @tylina/web build` and serve `apps/web/dist/`
over HTTPS (localhost is also supported). `pnpm --filter @tylina/web preview` serves a local
production build. The distribution also includes `embed.html` and the lightweight
`tylina-embed.js` module for arbitrary host pages. See the [embedding API](../packages/embed/README.md)
for source/resource snapshots, save callbacks, multiple instances, and disposal.
Vite emits relative, content-hashed compiler/font assets, including
their license notices. The initial bundle and optional tool assets still need a size audit.

Browser model connections have an explicit **API protocol** selector in Settings
→ Agent. Existing connections default to Chat Completions; select Responses
for an endpoint implementing the streamed Responses API. Model discovery uses
the same configured API base URL. Responses requests use `store: false` and
retain validated response context locally for tool continuation; opaque
reasoning context is only replayed to the same connection, base URL and model.
If a reasoning endpoint cannot return the encrypted reasoning needed for a
stateless tool continuation, the browser stops before running the tool instead
of silently dropping the context or switching protocols. Provider-specific
extensions are not automatically inferred. See the upstream
[Responses function-calling guide](https://developers.openai.com/api/docs/guides/function-calling)
and [stateless reasoning guide](https://developers.openai.com/api/docs/guides/reasoning)
for the protocol and continuation behavior.

The browser host saves canonical source and resource bytes in IndexedDB. Imported files
are browser copies; Save a copy creates a separate stored workspace. Download ZIP exports
the current workspace without requiring a successful save. Cache Storage contains only
rebuildable compiler, font, and package assets. Clearing site data removes browser workspaces;
keep ZIP backups for documents you need outside this browser.

Use the globe button in Workspaces or **File → Open from URL…** to open a GitHub repository,
a GitLab repository (including a configured instance), or a saved Tylina workspace link.
The dialog offers complete-repository, subdirectory, and dependency-only loading. Branch and
main-file options are expandable; the main file is relative to the selected workspace root.
Dependency-only loading fetches files as Typst requests them. Partial copies can be edited and
exported; direct push is available only for supported complete repositories.

For GitHub, **Connect GitHub · optional** accepts a token in the same dialog. An access or
rate-limit error expands that control and offers retry without losing the opening options.
Credentials use the shared account service and never enter workspace or share URLs. GitLab
authentication and account actions follow the selected instance. With multiple main-file
candidates, select Main in Files after opening. Repository limits and rejected entry types are
defined by the [repository implementation](../packages/repository/src).

Addresses work under any static deployment directory without a server rewrite:

```text
/app/?workspace=<opaque-id>&main=main.typ&file=chapter.typ&view=split
/app/?repo=https%3A%2F%2Fgithub.com%2Fjohanvx%2Ftypst-undergradmath&ref=main&main=undergradmath.typ
```

`main=` leaves the project without a selected main. `file` selects the Source file separately;
`view` accepts `document`, `split`, or `slides`. Browser Back/Forward restores navigation.
Typing and saving do not add history entries. A local workspace address only works in the
browser that stores its contents. Reopening a remote address reuses that browser's working copy,
preserving edits. **File → Workspace links…** also provides a link to the original remote commit;
unpublished local edits are not included in that share link. Credentials and unrelated host query
parameters are excluded from generated share links.

To verify the real public GitHub path after building:

```sh
TYLINA_WEB_PRODUCTION=1 TYLINA_REAL_GITHUB_SMOKE=1 pnpm --filter @tylina/web exec playwright test links.pw.ts
```

Fonts provides a real Typst preview with editable sample text, search, and an undoable
font setting insertion. Import `.ttf`, `.otf`, or `.ttc` files into the current workspace;
the compiler validates bytes before saving them under `fonts/`. Imported fonts survive
reloads and ZIP exports. Click an imported filename to reveal it in Files, where the
normal confirmed deletion workflow removes it from the workspace and compiler.

`pnpm --filter @tylina/web exec playwright test` runs the headed browser suite (headless in CI).
It covers Document input, Source undo/redo, delayed Chinese fonts, refresh recovery, ZIP
round trips, and real IndexedDB transactions and concurrent tab conflicts. A write-boundary
failure injection also checks error reporting, close prevention, and ZIP recovery.
Normal autosaves are quiet; the compact, single-line toolbar displays no changing save text.
Light, dark, narrow layouts and keyboard menus are checked in real browser windows.
The pinned Monaco patch handles cancellation at word-highlighter task creation, preserving
unexpected-error reporting when Source models are disposed or switched.
Source and Lens share a lazy Tinymist language Worker. First requests await source synchronization;
completion, hover, navigation, rename, tokens, colors, formatting, diagnostics, imported fonts,
and transitive package resources are verified with the real WASM module.
Navigation matches the pinned upstream analyzer: a computed import compiles, but its constant
binding may have no definition location, as with the native server.
After building, `TYLINA_WEB_PRODUCTION=1 pnpm --filter @tylina/web exec playwright test`
runs the editor interaction tests against the production assets.

The build emits a Web-targeted wasm-bindgen module, separate fonts, font license notices,
and `runtime.json` under `packages/wasm-runtime/generated/`. The output is ignored by Git.
`wasm-release` uses size optimization, thin LTO, one codegen unit, and aborting panics.
The host must execute the module in a Worker; a Rust panic requires replacing that Worker.
Generated assets record the same dependency source identity as the native LSP cache,
plus the compiler content hash and per-font hashes and real Typst metadata.
Noto CJK SC Serif/Sans regular and bold fonts come from pinned official upstream commits;
the build verifies their hashes and retains their OFL licenses. Font files stay separate,
including Chinese and math fonts, and are loaded only when the compiler requests them.
Build downloads can use Node's `--use-env-proxy` option when the environment needs a proxy.
The combined compiler/LSP module currently measures 42,130,753 bytes raw and 14,118,987 bytes
with gzip level 9. Fonts remain separate. These are artifact sizes, not startup measurements;
the full application size and loading audit remains on the acceptance checklist.

For a real browser Worker check:

```sh
node scripts/serve-wasm-smoke.mjs
```

Open `http://127.0.0.1:4179/tests/browser.html` and run the checks. This is a runtime test
fixture, not the Web product UI. Node integration tests instantiate the identical Web WASM
module and exercise compilation, mapping, incremental frames, diagnostics, memory
resources, computed package dependencies, and host-supplied package files.

`@tylina/document-intelligence/protocol` exports a host-independent client and an owned
Worker transport. The existing `@tylina/document-intelligence/node` entry owns native
process spawning/restart and filesystem path validation. A server integration can use the
native entry without changing the editor's provider contract; an embedding can select the
client Worker when it needs compilation to remain on the user's computer.

The production `@tylina/wasm-runtime` entry creates an owned Worker client. It resolves
missing fonts and registry archives before publishing a compile response, rediscovers dependencies
from the current source after a download failure, and uses a bounded Cache Storage store for derived bytes.
The real browser recovery tests cover retrying the same source and removing an unavailable font or
package, for both compilation and language queries. Verified bytes survive the recovery.
`pnpm test:wasm:browser` checks this client in a real browser, including warm font/compiler
reuse when subsequent network downloads are blocked.
