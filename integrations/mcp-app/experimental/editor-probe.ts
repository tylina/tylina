import { App } from '@modelcontextprotocol/ext-apps'
import { createEmbeddedEditor } from '../../../apps/web/src/embedded-editor'
import type { EmbeddedRuntime, EmbeddedWorkspace } from '../../../packages/embed/src/types'
import '../../../apps/web/src/web.css'
import { initialNote, proposeNote } from './research-note.mjs'

// A fixed synthetic fixture, not an admitted real workspace. This module is
// built only by the opt-in experimental test, never by the normal MCP package.
const app = new App({ name: 'Tylina visual draft probe', version: '0.1.0' })
const draft: EmbeddedWorkspace = { name: 'Synthetic draft', mainFile: 'main.typ', files: { 'main.typ': 'Packaged Tylina document.' } }
const initial = new Promise<{ fixture: string; source?: string; ownerRevision?: number }>((resolve, reject) => {
  const timer = setTimeout(() => reject(Error('Synthetic host did not supply a fixture')), 15000)
  app.ontoolresult = result => {
    clearTimeout(timer)
    const data = result.structuredContent as Record<string, unknown> | undefined
    if (result.isError) { reject(Error('Synthetic host fixture failed')); return }
    if (data?.fixture === 'synthetic' || data?.fixture === 'connected-editor' || data?.fixture === 'connected-pilot' || data?.fixture === 'inline-pilot') resolve({ fixture: data.fixture })
    else if (data?.fixture === 'research-note' && data.source === initialNote && typeof data.ownerRevision === 'number')
      resolve({ fixture: 'research-note', source: data.source, ownerRevision: data.ownerRevision })
    else reject(Error('Unsupported synthetic host fixture'))
  }
})
let revision = 'draft-0'
let counter = 0
let pilot = false
const runtime: EmbeddedRuntime = {
  async request(payload, signal) {
    signal?.throwIfAborted()
    if (payload.channel === 'language') throw Error('Source language service is out of scope for this visual probe')
    const result = await app.callServerTool({ name: pilot ? 'tylina_editor_pilot_runtime' : 'tylina_test_draft_runtime', arguments: { payload } }, { signal })
    const data = pilot ? result._meta?.editorRuntime : result.structuredContent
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
      if ((window as Window & { probeRejectSaves?: boolean }).probeRejectSaves) throw Error('Synthetic draft storage paused')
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
function mountRevisionControls(ownerRevision: number) {
  const section = document.getElementById('probe-note-revision')!
  const preview = document.getElementById('probe-note-preview') as HTMLButtonElement
  const apply = document.getElementById('probe-note-apply') as HTMLButtonElement
  const status = document.getElementById('probe-note-status')!
  const rendered = document.getElementById('probe-note-proposal')!
  let pending: { source: string; expectedRevision: string; base: string } | undefined
  const clear = () => { pending = undefined; apply.disabled = true; rendered.hidden = true }
  const run = async (action: () => Promise<void>) => {
    preview.disabled = true
    apply.disabled = true
    try { await action() }
    catch (error) { clear(); status.textContent = error instanceof Error ? error.message : 'Revision failed' }
    finally { preview.disabled = false; apply.disabled = !pending }
  }
  preview.onclick = () => { void run(async () => {
    clear()
    // Preview reads the live draft without asking the workspace owner to save it.
    const base = editor.snapshot().files['main.typ']
    const expectedRevision = revision
    const result = await app.callServerTool({
      name: 'tylina_test_note_revision', arguments: { source: base, expectedRevision }
    })
    const data = result.structuredContent as Record<string, unknown> | undefined
    if (result.isError || data?.expectedRevision !== expectedRevision ||
      typeof data?.source !== 'string' || data.source !== proposeNote(base)) throw Error('Unsupported simulated proposal')
    pending = { source: data.source, expectedRevision, base }
    rendered.textContent = data.source
    rendered.hidden = false
    status.textContent = 'Simulated revision ready. No changes applied.'
  }) }
  apply.onclick = () => { void run(async () => {
    if (!pending) return
    const root = document.getElementById('root')!
    root.inert = true
    try {
      const matches = () => pending?.expectedRevision === revision && editor.snapshot().files['main.typ'] === pending.base
      if (!matches()) throw Error('Draft changed. Preview a new revision.')
      if (!await editor.flush()) throw Error('Wait for the current draft to save')
      if (!matches()) throw Error('Draft changed. Preview a new revision.')
      const snapshot = editor.snapshot()
      // The synthetic owner commits first. Reconciliation below does not write files.
      let committed
      try {
        committed = await app.callServerTool({
          name: 'tylina_test_note_commit', arguments: { base: pending.base, source: pending.source, expectedOwner: ownerRevision }
        })
      } catch {
        // A lost response is not evidence that the write failed. Read the owner,
        // never replay the write automatically. This owner admits one fixture only.
        const observed = await app.callServerTool({ name: 'tylina_test_note_read_owner', arguments: {} })
        const data = observed.structuredContent as { source?: string; ownerRevision?: number } | undefined
        if (observed.isError || data?.ownerRevision !== ownerRevision + 1 || data.source !== pending.source)
          throw Error('Could not confirm that the test owner applied this proposal.')
        committed = observed
      }
      if (committed.isError || (committed.structuredContent as { ownerRevision?: number } | undefined)?.ownerRevision !== ownerRevision + 1)
        throw Error('Test owner rejected the proposal.')
      ownerRevision++
      const next = { ...snapshot, files: { ...snapshot.files, 'main.typ': pending.source } }
      const nextRevision = `draft-${++counter}`
      await editor.refreshWorkspace(next, { expectedRevision: revision, revision: nextRevision })
      revision = nextRevision
      Object.assign(window, { savedDraft: next })
      clear()
      status.textContent = 'Revision applied to the disposable test document.'
    } finally { root.inert = false }
  }) }
  section.hidden = false
}

function mountInlineSave(initialSource: string, initialVersion: string) {
  const label = document.getElementById('probe-label')!
  label.textContent = 'Tylina · edit, review and save in this panel'
  const review = document.createElement('button')
  review.type = 'button'
  review.textContent = 'Review changes'
  const pane = document.createElement('section')
  pane.setAttribute('aria-label', 'Save review')
  pane.hidden = true
  const beforeLabel = document.createElement('h2'), afterLabel = document.createElement('h2')
  beforeLabel.textContent = 'Before'; afterLabel.textContent = 'After'
  const before = document.createElement('pre'), after = document.createElement('pre')
  before.style.whiteSpace = after.style.whiteSpace = 'pre-wrap'
  const save = document.createElement('button')
  save.type = 'button'
  save.textContent = 'Save changes'
  const cancel = document.createElement('button')
  cancel.type = 'button'
  cancel.textContent = 'Cancel review'
  const status = document.createElement('p')
  status.setAttribute('role', 'status')
  pane.append(beforeLabel, before, afterLabel, after, save, cancel)
  label.after(review, status, pane)
  let baseline = initialSource, version = initialVersion, pending: string | undefined
  const current = () => editor.snapshot().files['main.typ'] ?? ''
  cancel.onclick = () => { pending = undefined; pane.hidden = true; review.focus() }
  review.onclick = () => {
    pending = current()
    pane.hidden = pending === baseline
    if (pane.hidden) { status.textContent = 'No changes to save.'; return }
    before.textContent = baseline
    after.textContent = pending
    status.textContent = 'Review the change below. The file has not been saved.'
  }
  save.onclick = async () => {
    const source = pending
    if (source === undefined || current() !== source) {
      pending = undefined
      pane.hidden = true
      status.textContent = 'Draft changed. Review it again before saving.'
      return
    }
    const root = document.getElementById('root')!
    root.inert = true
    save.disabled = review.disabled = cancel.disabled = true
    try {
      const result = await app.callServerTool({ name: 'tylina_inline_save', arguments: { source, expectedVersion: version } })
      const data = result.structuredContent
      if (!result.isError && data?.state === 'saved' && typeof data.version === 'string') {
        version = data.version
        baseline = source
        status.textContent = 'Saved in Codex.'
      } else {
        status.textContent = data?.state === 'changed' ? 'The file changed outside this panel. Nothing was overwritten.'
          : 'Could not confirm saving. Do not retry automatically.'
      }
    } catch {
      status.textContent = 'Could not confirm saving. Do not retry automatically.'
    } finally {
      pending = undefined
      pane.hidden = true
      save.disabled = cancel.disabled = false
      // Reopen this App to get a new baseline after an unsuccessful commit.
      review.disabled = status.textContent !== 'Saved in Codex.'
      root.inert = false
    }
  }
}

void Promise.all([app.connect(), initial]).then(async ([, fixture]) => {
  if (fixture.fixture === 'inline-pilot') {
    pilot = true
    const result = await app.callServerTool({ name: 'tylina_editor_pilot_source', arguments: {} })
    const data = result._meta?.editorFixture as { source?: string; version?: string } | undefined
    if (result.isError || typeof data?.source !== 'string' || typeof data.version !== 'string')
      throw Error('The trial document is unavailable.')
    draft.name = 'Tylina'
    draft.files['main.typ'] = data.source
    mountInlineSave(data.source, data.version)
  }
  if (fixture.fixture === 'connected-editor' || fixture.fixture === 'connected-pilot') {
    pilot = fixture.fixture === 'connected-pilot'
    const result = await app.callServerTool({ name: pilot ? 'tylina_editor_pilot_source' : 'tylina_hydrate_connected_fixture', arguments: {} })
    const metadata = result._meta as { editorFixture?: { source?: string; label?: string; maxBytes?: number } } | undefined
    const source = metadata?.editorFixture?.source
    if (result.isError || typeof source !== 'string' || new TextEncoder().encode(source).length > (pilot ? 24 * 1024 : 120))
      throw Error('The connected fixture is not available for editing.')
    draft.files['main.typ'] = source
    draft.name = pilot ? metadata?.editorFixture?.label || 'Tylina editor pilot' : 'Connected synthetic draft'
    const label = document.getElementById('probe-label')!
    label.textContent = pilot ? 'Tylina editor pilot · one self-contained file · confirm in Tylina Desktop' : 'Connected synthetic draft · review saving in Tylina Desktop'
    const queue = document.createElement('button')
    queue.type = 'button'
    queue.textContent = 'Queue for Tylina review'
    const status = document.createElement('p')
    status.setAttribute('role', 'status')
    const check = document.createElement('button')
    check.type = 'button'
    check.textContent = 'Check review status'
    check.hidden = true
    let proposalId: string | undefined
    const reviewMessage = (state: unknown, saved: unknown) => {
      switch (state) {
        case 'pending': return 'Waiting for approval in Tylina Desktop. Not saved.'
        case 'applying': return 'Tylina Desktop is applying the edit.'
        case 'applied':
          if (saved === true) return 'Applied and saved in Tylina Desktop.'
          if (saved === false) return 'Applied in Tylina Desktop, but saving was not confirmed. Check the document in Tylina.'
          break
        case 'declined': return 'Declined in Tylina Desktop.'
        case 'expired': return 'This review request expired.'
        case 'failed': return 'Tylina Desktop could not apply the edit.'
      }
      return 'Review outcome unknown. Check Tylina Desktop; do not resubmit.'
    }
    label.after(queue, check, status)
    check.onclick = async () => {
      if (!proposalId) return
      check.disabled = true
      try {
        const result = await app.callServerTool({ name: 'tylina_editor_pilot_status', arguments: { proposalId } })
        const data = result.isError ? undefined : result.structuredContent
        status.textContent = reviewMessage(data?.state, data?.saved)
      } catch {
        status.textContent = reviewMessage('unknown', undefined)
      } finally {
        check.disabled = false
      }
    }
    queue.onclick = async () => {
      queue.disabled = true
      try {
        const result = await app.callServerTool({ name: pilot ? 'tylina_editor_pilot_propose' : 'tylina_queue_connected_fixture',
          arguments: { source: editor.snapshot().files['main.typ'] } })
        if (result.isError || result.structuredContent?.state !== 'pending') throw Error('Review was not queued')
        if (pilot) {
          if (typeof result.structuredContent.proposalId !== 'string') throw Error('Missing review receipt')
          proposalId = result.structuredContent.proposalId
          check.hidden = false
        }
        status.textContent = reviewMessage('pending', undefined)
      } catch {
        status.textContent = 'Could not confirm that review was queued. Do not retry automatically.'
      }
    }
  }
  if (fixture.source !== undefined) { draft.name = 'Synthetic research note'; draft.files['main.typ'] = fixture.source }
  await editor.initialize({ runtime: 'remote', toolbar: false, locale: 'en', theme: 'light', agent: 'host',
    workspaceRevision: revision, workspace: draft })
  document.getElementById('probe-split')!.addEventListener('click', () => { void editor.setMode('split') })
  if (fixture.ownerRevision !== undefined) mountRevisionControls(fixture.ownerRevision)
  document.documentElement.dataset.ready = 'true'
}).catch(error => {
  const notice = document.getElementById('web-notice')!
  notice.textContent = error instanceof Error ? error.message : String(error)
  notice.hidden = false
})
window.addEventListener('pagehide', () => editor.dispose(), { once: true })
