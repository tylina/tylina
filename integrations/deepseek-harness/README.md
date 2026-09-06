# Tylina for DeepSeek Harness

Two self-contained profile bundles mount the same Web editor in the Harness sidebar:

- `@tylina/dsh-wasm`: compilation and Tinymist language services run in the browser's Workers.
- `@tylina/dsh-native`: the Node host runs the packaged Tinymist executables through an authenticated WebSocket.
  This artifact targets the build machine's operating system and CPU architecture.

Both include the complete built Web application, templates, browser resources, renderer and embedding entry.
Both also register every bundled Typst domain in Harness's Skills catalog using its released filesystem provider.
The complete Desktop Skills tree, including references, scripts and template resources, is copied at build time.
Bodies are loaded on demand; the Tylina provider adds no project/user roots or filesystem watchers.
The editor's source, resources, history, menus and persistence use the existing shared implementations.
The dialog preserves its editing session when hidden. A separate browser tab is also available.

## Build and install

Build from the Tylina checkout with its pinned Tinymist submodule and normal build prerequisites:

```sh
pnpm build:dsh
pnpm pack:dsh
```

`release/dsh` contains both `.tgz` bundles and a manifest with byte counts, SHA-256 and native platform identity.
Install **one** variant into an existing Web profile:

```sh
dsh plugin --profile web add /absolute/path/tylina-dsh-wasm-0.3.1.tgz
dsh --profile web
```

For native compilation, install `tylina-dsh-native-0.3.1.tgz` instead.
Remove the previous variant with `dsh plugin --profile web remove @tylina/dsh-wasm` before switching.
The bundles use the same `tylina` configuration row and must not be stacked together.
Custom profiles must contain `@deepseek-ai/dsh-base` and `@deepseek-ai/dsh-web-app` before the Tylina bundle.

There are no install scripts, source-checkout requirements or runtime binary downloads.
The native tarball preserves executable permissions through pnpm's `publishConfig.executableFiles`.
The integration currently targets the released Harness `0.1.2-rc.1` plugin contracts.

## Ownership

`plugin/src` owns the shared Cordis registration, sidebar action, static serving and socket adapter.
Each distribution bundles that implementation under its own client factory identity.
`packages/node-runtime` owns native LSP and compiler processes; `packages/embed` owns the browser socket carrier.
`packages/browser-host` converts that carrier into the same capabilities as local Workers.
Electron retains its own binary discovery and IPC adapters.

Both variants currently keep documents in browser storage, including normal file/folder import and ZIP recovery.
Native mode changes where compilation runs; it does not silently write browser drafts into the Harness filesystem.
The native compiler receives complete memory snapshots and cannot opt into disk-backed workspace compilation.
Every editor connection owns independent preview, command and language-service sessions.
Disconnection rejects pending work and destroys the native sessions. Reconnection starts a fresh editor session.

App routes and socket upgrades reuse Harness Connection authentication and Host/Origin checks.
The plugin adds no credentials, unauthenticated process endpoint, arbitrary network proxy or application launcher.
Use the normal Harness authenticated URL to log in before opening `/tylina/` directly.

## Acceptance

After packaging, with the supported `dsh` executable available:

```sh
pnpm test:dsh
```

This installs the tarballs into isolated profiles, launches the real Harness, and opens Chromium.
It verifies authentication, the sidebar action, actual compilation and formatting, CRLF preservation,
Source input, Undo/Redo, saving, hide/reopen, refresh restoration and native process cleanup.
It uses no model API key. Screenshots and isolated profile logs live under `.benchmarks`.
`node --test apps/desktop/tests/integrations/dsh-skills.mjs` also checks discovery, exact bodies and disposal
against the real released Cordis and Skill registry.
`node --test apps/desktop/tests/integrations/dsh-tools.mjs apps/desktop/tests/integrations/dsh-editor-connection.mjs`
checks the shared 18-tool catalog against the released Harness registry and the authenticated editor
connection over real sockets, including session isolation, cancellation and teardown. These boundary
tests do not invoke a model or prove the installed Agent loop.

The remaining integration work is tracked in `docs/plans/web-version.md`: Harness workspace/session binding,
Agent tools and canonical edits, shared external-change handling, and the broader product acceptance matrix.
