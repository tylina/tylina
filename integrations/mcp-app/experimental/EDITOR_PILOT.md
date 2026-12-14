# Tylina editor pilot for Codex

This is a local, source-built pilot, not an npm release. It opens Tylina’s
visual editor and a plain Typst source pane, not the rendered-page preview.
It works with one explicitly selected, self-contained Typst file (24 KiB max).
Imports, external assets, package downloads, advanced math controls, handwriting recognition, PPTX export and the
Monaco view are outside this pilot. The rest of the gateway retains the
permissions of the Desktop grant you export.

1. Build Tylina Desktop from this checkout and open the Typst project there.
   Export the existing **Connect external Agent** configuration to a private
   location. Do not commit that file: it is a credential for the open project.
2. From the repository root, prepare the MCP wrapper and bounded editor:
   ```sh
   npm --prefix integrations/mcp-app ci
   npm --prefix integrations/mcp-app run build
   pnpm --filter @tylina/web exec vite build --config vite.mcp-editor-probe.config.ts
   node integrations/mcp-app/experimental/pack-editor-probe.mjs
   ```
   The source checkout must already have its normal workspace dependencies
   and generated WASM assets prepared as for the Web build.
3. In the trusted Codex project you already use, add this server to its
   `.codex/config.toml`. Use absolute paths to Node, the CLI and the exported
   configuration. Restart the Codex session if it was already open:
   ```toml
   [mcp_servers.tylina]
   command = "/absolute/path/to/node"
   startup_timeout_sec = 30
   tool_timeout_sec = 30
   args = ["/absolute/path/to/tylina/integrations/mcp-app/src/cli.mjs", "--connection", "/private/path/to/exported-connection.json", "--editor-pilot", "main.typ"]
   ```
   Replace `main.typ` with the exact path relative to the project in Tylina.
   In a Codex chat, ask it to open the selected Typst draft for editing
   (explicit fallback: `tylina_open_editor_pilot`). Make a small edit and select
   **Queue for Tylina review**. In Tylina, open **Review proposed edit** and
   confirm the exact change. Only the desktop owner saves. Back in the visual
   editor, select **Check review status** to see whether the edit was saved.
   The model can also read status with the standard MCP review tools. Reconnect before
   starting another visual review from a new baseline.

Closing or revoking the Desktop connection invalidates its pending reviews.
If a proposal status is unknown, do not resubmit it automatically. The pilot
does not post source into model context to open. Other host rendering
and native Codex Desktop behavior need host-specific verification. A client
without MCP Apps can use the narrow standard MCP tools to submit a review and
check its status, still approving the change only in Tylina.
