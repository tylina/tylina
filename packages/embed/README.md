# Tylina embedding

`createTylinaEditor` mounts the shared Document-first editor in an owned iframe.
Each instance has its own React tree, Monaco models, source history, workers, and
MessageChannel. The parent page needs no editor CSS or framework dependency.

Build `apps/web` and serve the complete `dist/` directory. It includes a stable
`tylina-embed.js` ES module and `embed.html`, with relative, hashed runtime assets.
The same API is available as `@tylina/embed` to workspace/bundler consumers.

```js
import { createTylinaEditor } from '/tylina/tylina-embed.js'

const editor = await createTylinaEditor(document.querySelector('#editor'), {
  editorUrl: '/tylina/embed.html',
  workspace: {
    name: 'Notebook',
    mainFile: 'main.typ',
    files: { 'main.typ': '= A new idea\n\nStart writing.' },
    resources: { 'data/example.bin': new Uint8Array([1, 2, 3]) }
  },
  async onSave(workspace, { signal }) {
    // Your application owns storage. Resolve only after its write succeeds.
    await projectStore.save(workspace, { signal })
  },
  onError(error) { console.error(error.message) },
  theme: 'light',
  locale: 'en'
})

await editor.setMode('split')
const currentSourceAndResources = await editor.getWorkspace()
await editor.save()
// When the owning view closes:
editor.dispose()
```

Give the container an explicit height. `toolbar: false` leaves the Document's
contextual controls available for a host that supplies its own navigation.

Workspace paths are canonical relative paths, such as `chapters/方法 #1.typ`;
they are not file URIs or native server paths. `files` contains exact text and
`resources` contains `Uint8Array` bytes, including text-shaped binary resources.
`mainFile: null` opens file browsing. The current limits are 4096 files,
64 MiB per file, and 128 MiB per workspace. Font files participate in the same
resource and compiler lifecycle as in the standalone application.

The embedding does not require IndexedDB. Save callbacks are serialized; a
rejected callback keeps the old persistence baseline and the current edits.
`save()` retries and returns whether saving succeeded. A pending callback keeps
the input surface usable. Settle each callback or honor its disposal signal;
a host write is never timed out and overtaken by a later write.

`onChange()` is a lightweight notification to request a fresh `getWorkspace()`
snapshot when needed. It does not copy every resource on every keystroke.
`loadWorkspace(next)` flushes the current workspace before replacing the editor
session and its undo history; it rejects if the current work cannot be saved.
Workspace switching and deletion belong to the embedding host, so the iframe
shows file management without the standalone app's workspace picker.

For a host with external file changes, set `workspaceRevision` to its opaque
storage version. `onSave` then receives the current `revision` and must return
`{ revision }` after a conditional write succeeds. Admit a newer persisted
snapshot with `refreshWorkspace(next, { expectedRevision, revision })`.
Saving and refresh share one queue; an obsolete version is rejected without
changing the baseline. Keep versions outside the source/resource payload.

`refreshWorkspace` acknowledges the new storage snapshot, then the shared
external-edit coordinator reconciles it with current input. It preserves the
editor instance, models and Undo history. Conflicting unsaved input remains
available for review; it is never silently overwritten. Text, resources and
file lifecycle changes become one atomic Undo action, including BOM and EOL
changes. Use `loadWorkspace(next, { revision })` when intentionally switching
to a different document session. Unversioned save-only hosts keep the simpler
callback API and cannot request an external refresh.

Hosts with a native source editor can provide `onOpenSource({ filePath, range })`.
The file is workspace-relative and the optional range uses UTF-16 offsets.
Split and explicit source navigation then open the host's editor alongside Document.
Provide `onHistory(direction, filePath)` when the host owns canonical Undo/Redo;
temporary Lens and tool drafts retain their local history until committed.
`onSaveRequest()` handles the explicit Save shortcut after pending changes reach
`onSave`, allowing visual edits to update unsaved host buffers while Cmd/Ctrl+S
performs a host disk save. These capabilities are optional.

Enable `tools: true` at initialization to let your application's Agent use
`editor.listTools()` and `editor.callTool(name, input, { signal })`. These are
the same single `tylina` command tool used by Tylina's Agent. Call it with
`{ command: 'help', args: {} }` to discover available commands, then load only the
Skills and resources needed for the task. Read `file.read` before writing and pass
its exact `sha256` as `expectedSha256` to `file.edit` or `file.write`;
use `null` only to create a missing file.
Reads include current unsaved source, stale writes fail, and changes enter the
normal editor history. After edits, call `document.validate` and inspect
its result before claiming success. Cancellation waits for the operation to
settle; the iframe cancels outstanding calls when its workspace closes.

If your platform already has a conversation UI, provide `onOpenAgent()` to own
the Agent entry point. The document icon, Display/Tools menus and Agent shortcut
call this callback through the instance's private connection. The editor then
keeps its own conversation UI inactive; `tools: true` independently retains the
full document tool connection, including main-file changes and exports.
The callback only opens the host conversation: it does not send a prompt,
upload a selection or start inference. Rejecting it reports a recoverable error
while retaining the editor. Without this callback, the embedding uses Tylina's
built-in browser Agent and its user-configured model connections.

`dispose()` releases the iframe, listeners, requests, and runtime, and aborts the
host callback signal. Call `save()` first when the owning view needs a successful
save before closing. Unexpected frame navigation closes the connection as well.

The default runtime is client WASM. `createRuntime` is the typed extension point
for an owned compiler and language-service connection. Its request vocabulary
uses the shared Tinymist protocol, and its notifications carry real LSP messages.
The Node runtime and DSH integration use this same editor. See the
[SDK guide](../../integrations/npm-sdk/README.md) for host filesystems, runtime
cancellation and the shared command client.
