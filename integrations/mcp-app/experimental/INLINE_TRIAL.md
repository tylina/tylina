# Try Tylina directly inside Codex

This opt-in, source-built trial runs the real Tylina visual and plain-source editor
as an MCP App. Edit, review the before/after text, and save in the Codex panel.
You do not launch, install, or sign in to Tylina Desktop. Codex starts the local
MCP command automatically. This trial is not shipped in the npm package.

Build the editor resource from a prepared source checkout using the commands in
[the editor build notes](EDITOR_PILOT.md#tylina-editor-pilot-for-codex) (step 2).
Create a **separate disposable** private directory, containing only `main.typ`
and the marker `.tylina-inline-trial`. Do not put real documents here:

```sh
trial="$(mktemp -d)"
chmod 700 "$trial"
printf 'Tylina inline trial v1\n' > "$trial/.tylina-inline-trial"
printf '= Tylina trial\nEdit this sentence in Codex.\n' > "$trial/main.typ"
```

In your existing trusted Codex project's `.codex/config.toml`, add one stanza
with the absolute Node, script, and disposable directory paths. Choose an unused
server name and preserve any existing MCP settings:

```toml
[mcp_servers.tylina_inline_trial]
command = "/absolute/path/to/node"
args = ["/absolute/path/to/tylina/integrations/mcp-app/experimental/inline-trial.mjs", "/absolute/path/to/trial"]
startup_timeout_sec = 30
tool_timeout_sec = 30
```

Open a new chat in that same Codex project and ask it to open the Tylina editor
for the test document. The tool is `tylina_open_editor_pilot`. Edit the sentence
in the visual editor. **Review changes** must not write the file. Then select
**Save changes** and look for **Saved in Codex**. You can use Undo and save again.
Remove just the trial server stanza after the test.

The local command is scoped to one existing `main.typ` in the selected private
trial directory. The UI does not open files directly. The compiler is memory-only
WASM, with no external assets, packages, or imports. Ordinary stale saves are
refused; this is not a multi-writer filesystem lock, a production workspace
integration, or acceptance of a native Codex UI version.
