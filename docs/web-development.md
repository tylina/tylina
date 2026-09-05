# Web development

The Web port is under active implementation. The shared compiler, protocol, and Worker
transport are available; the embeddable editor and standalone Web application are not
complete yet. The authoritative remaining acceptance checklist is [the Web plan](plans/web-version.md).

Tylina uses one pinned `vendor/tinymist` submodule for the native sidecar, native LSP, and
WebAssembly compiler. Changes to that dependency are committed and pushed to
`OrangeX4/tinymist:feat/tylina-web` before updating the parent repository pointer.

```sh
git submodule update --init --recursive
pnpm install --frozen-lockfile
rustup target add wasm32-unknown-unknown
cargo install wasm-pack --version 0.15.0 --locked
node scripts/prepare-web-runtime.mjs
node --test packages/wasm-runtime/tests/compiler.test.mjs
```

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
missing fonts and registry archives before publishing a compile response, retries pending
downloads after a failure, and uses a bounded Cache Storage store for derived bytes.
`pnpm test:wasm:browser` checks this client in a real browser, including warm font/compiler
reuse when subsequent network downloads are blocked.
