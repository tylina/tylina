import { expect, test, vi } from 'vitest'
import { createAgentWorkspace } from '../../../../packages/browser-host/src/agent/workspace'
import { createBrowserLifecycle } from '../../../../packages/browser-host/src/lifecycle'
import type { BrowserWorkspaceStore } from '../../../../packages/browser-host/src/workspace/store'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'

test('Agent text creation does not decode unrelated resources to check the workspace budget', async () => {
  vi.stubGlobal('window', new EventTarget()); vi.stubGlobal('document', new EventTarget())
  const lifecycle = createBrowserLifecycle(() => undefined)
  let saved: PersistedWorkspaceRecord = { rootPath: '/workspace', mainFilePath: null, activeSourceFilePath: null,
    files: {}, resources: { '/workspace/large.bin': { path: '/workspace/large.bin', kind: 'other', contentsBase64: 'AAAA'.repeat(1024 * 1024) } } }
  lifecycle.api.updateWorkspaceState!(saved)
  lifecycle.api.readyForOpenTypstPaths!()
  lifecycle.api.onCanChangeWorkspace!(() => true)
  lifecycle.api.onSave!(async () => true)
  const transaction = {
    readWorkspace: async () => saved,
    writeWorkspace(next: PersistedWorkspaceRecord) { saved = next; lifecycle.api.updateWorkspaceState!(next) }
  }
  const store = { database: { transaction: async (update: (tx: typeof transaction) => unknown) => update(transaction) },
    notifyExternalChange() {} } as unknown as BrowserWorkspaceStore
  const decode = vi.spyOn(globalThis, 'atob').mockImplementation(() => { throw new Error('Unrelated resource was decoded') })
  try {
    const result = await createAgentWorkspace('/workspace', store, lifecycle).apply([
      { file: 'new.typ', expectedSha256: null, bytes: new TextEncoder().encode('A new document.') }
    ], new AbortController().signal)
    expect(result.files[0].file).toBe('new.typ')
    expect(saved.files['/workspace/new.typ'].contents).toBe('A new document.')
    expect(saved.resources['/workspace/large.bin'].contentsBase64!.length).toBe(4 * 1024 * 1024)
    expect(decode).not.toHaveBeenCalled()
  } finally { decode.mockRestore(); lifecycle.dispose(); vi.unstubAllGlobals() }
})
