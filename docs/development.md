# Development

Development requires pnpm (the repository pins `pnpm@11.9.0`) and a Rust/Cargo toolchain. The first development or package run prepares the pinned Tinymist LSP and builds the native Tylina sidecar.

```bash
git submodule update --init --recursive
pnpm install --frozen-lockfile
pnpm dev
```

Useful repository-level commands:

```bash
pnpm typecheck          # TypeScript checks across the workspace
pnpm test               # TypeScript/Vitest suites
pnpm build              # Build all workspace packages, including Web and Electron
pnpm test:lsp-smoke     # Real pinned Tinymist LSP smoke tests
pnpm package:dir        # Unpacked application for a local smoke check
pnpm package            # Package the current platform into release/
```

Native distributables must be built on their target operating system because the Rust sidecar, Tinymist LSP, and `node-pty` are platform-specific. See [docs/releasing.md](releasing.md) for the release matrix and signing inputs.

The Web host shares the editor and compiles locally in a WASM Worker. It supports browser
workspaces, file/folder imports and ZIP downloads; remaining Web capabilities are tracked
in [the Web development guide](web-development.md).

```bash
pnpm prepare:web-runtime # Requires wasm-pack and the wasm32-unknown-unknown Rust target
pnpm dev:web             # Standalone Web application
pnpm build:web           # Static output in apps/web/dist
pnpm test:web:browser    # Real browser writing and workspace checks
```

## Repository layout

```text
apps/desktop/                   Electron main, preload, window entries, tests, and resources
apps/web/                       Standalone browser application and static build
packages/editor/                Shared editor UI, source models, rendering, and static assets
packages/editor-host/           Typed host capabilities and shared data contracts
packages/browser-host/          Browser storage, file workflows, menus, and lifecycle
packages/repository/            Portable GitHub client and verified repository downloads
packages/node-runtime/          Shared native compiler/LSP sessions outside Electron
packages/embed/                 Lightweight editor embedding SDK
integrations/dsh-tylina/          Independent dsh-tylina submodule (native and WASM bundles)
packages/document-intelligence/ TypeScript provider contracts and editing boundary
crates/tylina-tinymist/           Native Typst/Tinymist sidecar
packages/wasm-runtime/          Browser WASM build and real-runtime tests
vendor/tinymist/                Pinned Tinymist submodule shared by native and Web builds
scripts/                        Runtime preparation and benchmarks
docs/agents/                    Product, architecture, roadmap, and acceptance contracts
local/                          Optional local reference checkouts (not runtime dependencies)
```

DeepSeek Harness integration is maintained in [tylina/dsh-tylina](https://github.com/tylina/dsh-tylina).
It has its own lockfile, tests, and release artifacts. Its standalone build consumes compiled
Tylina npm dependencies; it does not clone or compile the core repository. From this repository, `pnpm build:dsh` prepares and builds that checkout;
`pnpm pack:dsh` creates its two bundle archives. See its README for installation and npm distribution.

The bundled Help menu documents live in `apps/desktop/resources/help/`. They are ordinary localized `.typ` workspaces and are packaged beside the native runtime resources.

## Project contracts

The durable product and implementation constraints are documented in:

- [Product design](agents/product-design.md)
- [Document editing model](agents/document-editing-model.md)
- [Architecture](agents/architecture.md)
- [AI-native Tylina](agents/ai-native-tylina.md)
- [Tylina MCP tools](agents/mcp-tools.md)
- [Roadmap](agents/roadmap.md)
- [Current tasks](agents/todos.md)

These documents define the expected product behavior and implementation boundaries. Read the relevant contract before changing a feature.
