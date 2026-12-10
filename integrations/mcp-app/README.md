# Tylina MCP Apps (experimental)

Use Tylina's existing document runtime inside a standards-compatible MCP Apps host. This integration is a single self-contained HTML resource built with the official [MCP Apps SDK](https://github.com/modelcontextprotocol/ext-apps), with no nested iframe, external UI assets or separate document engine.

The first release candidate provides a real rendered-page preview, page navigation, zoom, compiler diagnostics, optional fullscreen (host-dependent), explicit page-context sharing with the agent, and user-initiated PDF export. The original `tylina` command gateway is still available to agents that do not support UI. The preview supports English and Simplified Chinese and adopts the host theme.

This is a source-checkout preview, not yet an npm release. It uses the published Tylina SDK and matching native platform packages (currently 0.15.2). These published 0.15.2 dependencies are locked compatibility artifacts with
`UNLICENSED` metadata, not the MIT source-built release candidate. Public
npm packaging remains blocked until matching SDK/native artifacts built from
the MIT-licensed [source](https://github.com/tylina/tylina) are available and
their bundled third-party notices are reviewed. The preview package is
currently marked private to prevent publication.

## Install from source

Node.js 22.19+ or 24, macOS/Windows/Linux on x64 or arm64 with a matching native SDK runtime.

```sh
git clone https://github.com/tylina/tylina.git
cd tylina/integrations/mcp-app
npm ci
npm run build
```

Use an absolute path to this checkout's `src/cli.mjs` and your document directory. Workspace mode reads the chosen local directory; it does not automatically scan or select another project.

### Codex local MCP

```sh
codex mcp add tylina -- node /absolute/path/to/tylina/integrations/mcp-app/src/cli.mjs \
  --workspace /absolute/path/to/document-project --main main.typ
```

Ask the agent: **Open the current document in Tylina.**

Alternatively, use the common MCP server configuration:

```json
{
  "mcpServers": {
    "tylina": {
      "command": "node",
      "args": [
        "/absolute/path/to/tylina/integrations/mcp-app/src/cli.mjs",
        "--workspace", "/absolute/path/to/document-project",
        "--main", "main.typ"
      ]
    }
  }
}
```

A client with MCP Apps should mount the resource associated with `tylina_open_document`. Clients without visual support can use the tool's structured page summary and the existing `tylina` gateway.

### Connect the current Tylina Desktop editor

Use the editor's **Connect external Agent** control to export its MCP configuration to a private location. Replace the workspace arguments with:

```sh
node /absolute/path/to/tylina/integrations/mcp-app/src/cli.mjs --connection /private/path/to/mcp.json
```

This reuses the editor's current workspace and its authorization boundary. Do not share the connection file. The explicit connection-file forwarding path is covered by an acceptance test. Live-editor UI end-to-end validation with unsaved changes is still pending.

### Packaging and testing

For a disposable local install of the actual packed preview, not relying on
the source directory at runtime, run:

```sh
npm run test:packed-install
```

This builds and packs the private package, installs its tarball and matching
optional native runtime into a temporary consumer directory using the public
npm registry, invokes the installed `tylina-mcp` binary through npm, checks
resource discovery, rendering/validation, text fallback and PDF export on a
synthetic research note, and removes the temporary directory. It does not
alter your MCP settings or global npm configuration. This is a compatibility
check of the currently locked packages, not release approval.

After building the source SDK and matching platform native tarball, the same
test can verify the private, locally staged candidate without publishing
either package or changing the checkout's compatibility pins:

```sh
npm run test:packed-install -- /absolute/path/to/tylina-sdk.tgz /absolute/path/to/matching-native.tgz
```

Use only trusted artifacts built from the same source revision. The test
checks exact local tarball integrity in the temporary consumer lockfile,
matching versions/platform, MIT metadata and core license files, the SDK's
bundled-dependency notice inventory, and the same installed preview workflow.
The staged package stays private. This verifies one local platform, not a
public release or a comprehensive legal audit. With Chromium installed
(`npx playwright install chromium`), set `TYLINA_TEST_PACKED_VIEW=1` to
also mount the installed resource in the reference AppBridge and exercise its
page navigation, diagnostics and explicit PDF export. Ordinary CI enables
this for the current registry compatibility package.

For a manual local tarball trial, run `npm pack`, then in a separate local npm
project run `npm install /absolute/path/to/tylina-mcp-0.1.0-alpha.1.tgz`.
Use `npm exec --no -- tylina-mcp --help` or `--version` from that project.
For a persistent MCP client configuration, use the absolute path to
`node_modules/tylina-mcp/src/cli.mjs` in that project with Node and the same
workspace arguments above. Do not omit optional dependencies in workspace
mode. The interactive preview reads the selected workspace; explicit PDF
export creates a new file. The separately exposed original command gateway
retains the SDK or connected editor's own command and authorization boundary.


```sh
npx playwright install chromium
npm test
npm run test:packed-install
npm pack
```

The stdio tests cover explicit connection-file forwarding and run a real stdio session with the native Typst runtime and checks tool/resource discovery, actual page images, diagnostics, PDF export, workspace-relative paths, and no-overwrite behavior. The browser test connects a sandboxed browser View to the official MCP AppBridge and the same real MCP server; it checks interaction, localization, theme, fullscreen and explicit model-context sharing.

### Publication gates

The package is not ready for public release. Use `npm run verify:release` to
check the release dependency metadata. It intentionally fails today and is
also the checkout's `prepublishOnly` guard. Clearing that gate is necessary,
not sufficient:

- Build the SDK and six OS/architecture native runtime packages from the exact
  public source release; verify matching immutable versions, smoke tests,
  MIT first-party license metadata and bundled license files.
- Complete third-party notice/source review for the new artifacts. The
  source-built SDK `0.15.3-alpha.1` packaging audit identified three npm
  packages without standalone notices: `@resvg/resvg-wasm@2.6.2` (MPL-2.0),
  `isarray@1.0.0` (MIT), and `tr46@0.0.3` (MIT). The SDK bundler now copies
  the packaged README or pinned upstream license text (with exact upstream
  provenance in its notice manifest), and fails if any inventoried bundled
  dependency lacks a notice. See the
  [pinned supplements](https://github.com/tylina/tylina/tree/main/integrations/npm-sdk/license-overrides)
  and review source obligations for the actual distribution, in particular
  MPL-2.0. Native packages now preserve Tylina's MIT and Tinymist's Apache
  license files plus a target-filtered Rust dependency/notice inventory.
  [Native review details](https://github.com/tylina/tylina/blob/main/integrations/npm-sdk/NATIVE_NOTICE_REVIEW.md)
  record unresolved upstream notices and source/combined-work obligations.
  The formal native release gate refuses unresolved review items; MIT
  metadata is not a complete distribution audit.
- Replace all compatibility pins with the exact reviewed registry artifacts,
  regenerate the lockfile, and rerun clean-install and preview acceptance on
  the supported platforms. Confirm real graphical host support separately
  before advertising it. Keep the full editor probe excluded.

### Host verification

Verified locally: macOS arm64, Codex CLI 0.164.0 (the tool call), and the official AppBridge browser host. The optional acceptance path also verifies a real Codex AppServer 0.164.0 process against the same reference browser host: UI resource discovery/read, mounted preview, page navigation, validation and explicit page-context selection through AppServer tool calls. This is not graphical Codex Desktop UI acceptance.

With Codex CLI installed, reproduce this path without changing its installed configuration or using a model account:

```sh
TYLINA_TEST_CODEX_APP_SERVER=1 npm test
```

The test creates an isolated HOME/CODEX_HOME, an ephemeral AppServer thread, and a synthetic two-page document, then disposes them. Set `TYLINA_CODEX_PATH` if the Codex executable is not on PATH. The separate AppServer test is opt-in; the normal MCP and reference-bridge tests run regardless.

See [the shared editor adapter plan](EDITOR_ADAPTER.md) for the direct-mount, runtime, versioned persistence and host acceptance gates, including a separate opt-in synthetic visual/plain-source editor packaging probe. That larger probe is not registered or shipped by this package. Other graphical desktop hosts require their own evidence before claiming support.

| Host | Current status |
| --- | --- |
| Standard MCP clients | Text command gateway and preview summary verified |
| MCP Apps reference bridge | Interactive preview verified |
| Codex CLI | Actual preview tool invocation verified; no embedded UI |
| Codex AppServer | Actual resource discovery/read and in-view tool calls through reference AppBridge verified (0.164.0) |
| Codex Desktop | Graphical host mounting/interaction acceptance pending |
| ChatGPT, Claude, VS Code/Copilot, Cursor | Target hosts; transport and UI support vary by version and platform |

A cloud-hosted agent cannot access your local filesystem just because it recognizes MCP Apps. Remote HTTPS support requires a separate authenticated transport and isolated per-user workspaces.

## 中文

本实验集成复用 Tylina 已有的 SDK 和原生编译器，通过标准 MCP Apps UI 资源提供真实文档预览、翻页、缩放、诊断和 PDF 导出。支持 UI 的客户端可以打开交互面板；不支持 UI 的客户端仍可使用原有 `tylina` MCP 命令。当前可从源码安装，尚未发布独立 npm 包。

完整 WYSIWYG 编辑、云端 HTTPS MCP、多工作区授权和各客户端的真实交互验证属于后续阶段。DSH、Tinymist 集成保持独立，避免复制编辑器或编译器。

## License

[MIT](LICENSE). Third-party dependencies and assets retain their own licenses.
