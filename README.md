# Tylina

Tylina is a desktop editor for [Typst](https://typst.app/). It lets you write on the typeset page and open the complete Typst source beside it whenever you need it. Visit the [Tylina website](https://tylina.github.io/) for product information.

> Tylina is under active development. Core writing and project workflows are usable, but releases should still be treated as pre-stable.

Tylina is proprietary software. This repository is not an open-source distribution.

## Highlights

- **Write on the document** — click, type, and select content on the typeset page.
- **Document and Split views** — open a full source editor beside the document when you want to work directly with Typst code.
- **Typst editing support** — compilation, diagnostics, completion, formatting, navigation, symbols, fonts, and export are provided through Typst and Tinymist.
- **Local workspaces** — open a draft, one `.typ` file, or a complete folder containing multiple source files and resources.
- **Visual tools** — build formulas and tables, edit Mermaid and Quiver diagrams, browse symbols, and import content from common formats.
- **Writing and presentation workflows** — version history, workspace terminal, Slides Mode, Presenter Mode, and multi-format export.
- **English and Simplified Chinese UI** — including a bundled Typst help workspace available from the Help menu.

## Editing views

Tylina has two primary views:

- **Document** is the default writing surface.
- **Split** places the complete source editor beside the same Document surface.

Use Source Lens for a short section near the current selection, the Preamble Area for imports and document settings, and Split for unrestricted source editing.

## Development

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
pnpm build              # Build packages and the Electron application
pnpm test:lsp-smoke     # Real pinned Tinymist LSP smoke tests
pnpm package:dir        # Unpacked application for a local smoke check
pnpm package            # Package the current platform into release/
```

Native distributables must be built on their target operating system because the Rust sidecar, Tinymist LSP, and `node-pty` are platform-specific. See [docs/releasing.md](docs/releasing.md) for the release matrix and signing inputs.

The Web host shares the editor and compiles locally in a WASM Worker. It supports browser
workspaces, file/folder imports and ZIP downloads; remaining Web capabilities are tracked
in [the Web development guide](docs/web-development.md).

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
integrations/deepseek-harness/   Independent dsh-tylina submodule (native and WASM bundles)
packages/document-intelligence/ TypeScript provider contracts and editing boundary
crates/tylina-tinymist/         Native Typst/Tinymist sidecar
packages/wasm-runtime/          Browser WASM build and real-runtime tests
vendor/tinymist/                Pinned Tinymist submodule shared by native and Web builds
scripts/                        Runtime preparation and benchmarks
docs/agents/                    Product, architecture, roadmap, and acceptance contracts
local/                          Optional local reference checkouts (not runtime dependencies)
```

DeepSeek Harness integration is maintained in [tylina/dsh-tylina](https://github.com/tylina/dsh-tylina).
It has its own lockfile, tests, release artifacts, and a pinned Tylina source revision, so it also builds
from a standalone clone. From this repository, `pnpm build:dsh` prepares and builds that checkout;
`pnpm pack:dsh` creates its two bundle archives. See its README for installation and future npm distribution.

The bundled Help menu documents live in `apps/desktop/resources/help/`. They are ordinary localized `.typ` workspaces and are packaged beside the native runtime resources.

## Project contracts

The durable product and implementation constraints are documented in:

- [Product design](docs/agents/product-design.md)
- [Document editing model](docs/agents/document-editing-model.md)
- [Architecture](docs/agents/architecture.md)
- [AI-native Tylina](docs/agents/ai-native-tylina.md)
- [Tylina MCP tools](docs/agents/mcp-tools.md)
- [Roadmap](docs/agents/roadmap.md)
- [Current tasks](docs/agents/todos.md)

These documents define the expected product behavior and implementation boundaries. Read the relevant contract before changing a feature.
