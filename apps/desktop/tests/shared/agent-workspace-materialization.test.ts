import { afterEach, expect, test, vi } from 'vitest'
import { createAgentWorkspace } from '../../../../packages/browser-host/src/agent/workspace'
import { createBrowserLifecycle } from '../../../../packages/browser-host/src/lifecycle'
import type { BrowserWorkspaceStore } from '../../../../packages/browser-host/src/workspace/store'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'

const disposals: (() => void)[] = []
afterEach(() => { disposals.splice(0).forEach(dispose => dispose()); vi.unstubAllGlobals() })
function fixture() {
  vi.stubGlobal('window', new EventTarget()); vi.stubGlobal('document', new EventTarget())
  const lifecycle = createBrowserLifecycle(() => undefined)
  disposals.push(() => lifecycle.dispose())
  const workspace: PersistedWorkspaceRecord = { rootPath: '/drafts/fresh', mainFilePath: null,
    activeSourceFilePath: null, files: {}, resources: {} }
  lifecycle.api.updateWorkspaceState!(workspace)
  lifecycle.api.readyForOpenTypstPaths!()
  lifecycle.api.onCanChangeWorkspace!(() => true)
  const save = vi.fn(async () => false)
  lifecycle.api.onSave!(save)
  const transaction = vi.fn()
  const store = { database: { readWorkspace: async () => null, transaction } } as unknown as BrowserWorkspaceStore
  return { lifecycle, workspace, save, store, transaction }
}

test('a fresh Draft reaches the normal save gate before Agent creates files', async () => {
  const f = fixture()
  const agent = createAgentWorkspace(f.workspace.rootPath, f.store, f.lifecycle, async () => [])
  await expect(agent.apply([{ file: 'new.typ', bytes: new TextEncoder().encode('New'), expectedSha256: null }],
    new AbortController().signal)).rejects.toThrow('Resolve the workspace save issue')
  expect(f.save).toHaveBeenCalledOnce()
  expect(f.transaction).not.toHaveBeenCalled()
})

test('workspace switching while resolving an absent file cannot save or write the old workspace', async () => {
  const f = fixture()
  const agent = createAgentWorkspace(f.workspace.rootPath, f.store, f.lifecycle, async () => {
    f.lifecycle.api.updateWorkspaceState!({ ...f.workspace, rootPath: '/drafts/other' })
    return []
  })
  await expect(agent.apply([{ file: 'new.typ', bytes: new Uint8Array([65]), expectedSha256: null }],
    new AbortController().signal)).rejects.toThrow('no longer open')
  expect(f.save).not.toHaveBeenCalled()
  expect(f.transaction).not.toHaveBeenCalled()
})

test('reading a nonexistent file in a fresh Draft reports a missing file, not a closed editor', async () => {
  const f = fixture()
  const agent = createAgentWorkspace(f.workspace.rootPath, f.store, f.lifecycle, async () => [])
  await expect(agent.read('missing.typ')).rejects.toThrow('Workspace file is unavailable')
})
