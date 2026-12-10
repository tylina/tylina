import { App } from '@modelcontextprotocol/ext-apps'
import { createEmbeddedEditor } from '../../../apps/web/src/embedded-editor'
import type { EmbeddedRuntime, EmbeddedWorkspace } from '../../../packages/embed/src/types'
import '../../../apps/web/src/web.css'

// A fixed synthetic fixture, not an admitted real workspace. This module is
// built only by the opt-in experimental test, never by the normal MCP package.
const app = new App({ name: 'Tylina visual draft probe', version: '0.1.0' })
const draft = { name: 'Synthetic draft', mainFile: 'main.typ', files: { 'main.typ': 'Packaged Tylina document.' } }
let revision = 'draft-0'
let counter = 0
const runtime: EmbeddedRuntime = {
  async request(payload, signal) {
    signal?.throwIfAborted()
    if (payload.channel === 'language') throw Error('Source language service is out of scope for this visual probe')
    const result = await app.callServerTool({ name: 'tylina_test_draft_runtime', arguments: { payload } }, { signal })
    const data = result.structuredContent
    if (result.isError || !data || typeof data !== 'object' || !Object.hasOwn(data, 'value')) {
      throw Error('Synthetic draft runtime failed')
    }
    return (data as { value: unknown }).value
  },
  onNotification() { return () => {} },
  dispose() {}
}
const editor = createEmbeddedEditor({
  root: document.getElementById('root')!, toolbar: document.getElementById('web-toolbar')!,
  notice: document.getElementById('web-notice')!, keyboardTarget: window,
  carrier: {
    async onSave(workspace: EmbeddedWorkspace, { signal, revision: expected }) {
      signal.throwIfAborted()
      if (expected !== revision) throw Error('Draft revision changed')
      revision = `draft-${++counter}`
      // This is test-only in-memory persistence and never a remote write receipt.
      Object.assign(window, { savedDraft: workspace })
      return { revision }
    },
    onOpenAgent() {},
    createRuntime: () => runtime
  }
})
void app.connect().then(async () => {
  await editor.initialize({ runtime: 'remote', toolbar: false, locale: 'en', theme: 'light', agent: 'host',
    workspaceRevision: revision, workspace: draft })
  document.getElementById('probe-split')!.addEventListener('click', () => { void editor.setMode('split') })
  document.documentElement.dataset.ready = 'true'
}).catch(error => {
  const notice = document.getElementById('web-notice')!
  notice.textContent = error instanceof Error ? error.message : String(error)
  notice.hidden = false
})
window.addEventListener('pagehide', () => editor.dispose(), { once: true })
