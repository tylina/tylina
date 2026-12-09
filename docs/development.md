# Development

Development requires pnpm (the repository pins `pnpm@11.9.0`) and a Rust/Cargo toolchain. The first development or package run prepares the pinned Tinymist LSP and builds the native Tylina sidecar.

```bash
git clone --recurse-submodules https://github.com/tylina/tylina.git
cd tylina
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
pnpm prepare:web-runtime # Rebuild only the generated Web runtime
pnpm dev:web             # Rebuild the current runtime, then start the standalone Web application
pnpm build:web           # Static output in apps/web/dist
pnpm test:web:browser    # Real browser writing and workspace checks
```

## Repository layout

```text
apps/desktop/                   Electron adapters, window entries and host tests
apps/web/                       Browser entrypoints and host tests
packages/editor/                Shared editor UI, source models, rendering and tests
packages/editor-host/           Host capabilities and shared contracts
packages/browser-host/          Browser storage, files, Agent and lifecycle
packages/node-runtime/          Native compiler/LSP and filesystem adapters
packages/wasm-runtime/          Browser Worker, WASM and runtime tests
packages/document-intelligence/ Provider contracts and editing semantics
packages/agent-tools/           Shared Agent commands and tool execution
packages/templates/             Template discovery and materialization rules
packages/repository/            Git objects, state and remote providers
packages/embed/                 Embedding protocol and client
packages/sdk/                   Public SDK and CLI implementation
integrations/npm-sdk/           Compiled npm distribution assembly
integrations/mcp-app/           Standards-based MCP Apps preview and export adapter
integrations/github-pages/      Web artifact packaging
integrations/dsh-tylina/         Independent DSH submodule
integrations/tylina-skill/       Independent Skills, authoring and template content
integrations/website/           Independent public website submodule
crates/tylina-tinymist/          Shared Native/WASM Rust compiler
vendor/tinymist/                Pinned Tylina Tinymist fork
resources/help/                Shared product Help documents
tests/                         Shared fixtures and cross-package checks
benchmarks/                    Performance suites
artifacts/native/              Generated native binaries, ignored by Git
local/                         Disposable reference checkouts, never build inputs
```

DeepSeek Harness integration is maintained in [tylina/dsh-tylina](https://github.com/tylina/dsh-tylina).
It has its own lockfile, tests, and release artifacts. Its standalone build consumes compiled
Tylina npm dependencies; it does not clone or compile the core repository. From this repository, `pnpm build:dsh` prepares and builds that checkout;
`pnpm pack:dsh` creates its two bundle archives. See its README for installation and npm distribution.

Submodules are for independently maintained repositories: our Tinymist fork, Skills, DSH and website.
Shared editor/runtime code stays in the pnpm/Rust workspaces so changes can be verified together.
The parent pins exact submodule commits; publish child commits before advancing parent pointers.
The website consumes pinned compiled Web artifacts, not a source checkout of the editor, and keeps its own lockfile.

The bundled Help menu documents live in `resources/help/`. They are ordinary localized `.typ` workspaces and are packaged beside the native runtime resources.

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
