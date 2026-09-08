// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, test, vi } from 'vitest'
import type { PersistedWorkspaceRecord, WorkspacePersistenceApi, WorkspaceSessionSaveResult } from '@tylina/editor-host/workspace-persistence'
import { useWorkspaceDurability, type WorkspaceDurabilityController } from '../../../../../packages/editor/src/workspace/use-workspace-durability'
import { createWorkspaceWriteQueue } from '../../../../../packages/editor/src/workspace/workspace-write-queue'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const roots: ReturnType<typeof createRoot>[] = []
afterEach(async () => { for (const root of roots.splice(0)) await act(async () => root.unmount()) })
function deferred<T>() { let resolve!: (value: T) => void, reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no }); return { promise, resolve, reject } }
const record = (text: string, rootPath = '/workspace'): PersistedWorkspaceRecord => ({
  rootPath, mainFilePath: `${rootPath}/main.typ`, activeSourceFilePath: `${rootPath}/main.typ`,
  files: { [`${rootPath}/main.typ`]: { path: `${rootPath}/main.typ`, contents: text } }, resources: {}
})
const opened = (workspace: PersistedWorkspaceRecord) => ({ workspace, recentEntry: {
  kind: 'workspace' as const, rootPath: workspace.rootPath, mainFilePath: workspace.mainFilePath, label: 'Project', updatedAt: 1
} })
async function setup(draft = false) {
  let kind: 'workspace' | 'untitled' = draft ? 'untitled' : 'workspace'
  let current = record('Old contents'), controller!: WorkspaceDurabilityController
  const old = current, baseline = { current: current as PersistedWorkspaceRecord | null }
  const save = deferred<Awaited<ReturnType<WorkspacePersistenceApi['saveWorkspace']>>>()
  const saveAs = deferred<Awaited<ReturnType<WorkspacePersistenceApi['saveWorkspaceAs']>>>()
  const restore = deferred<Awaited<ReturnType<WorkspacePersistenceApi['restoreWorkspaceMainFile']>>>()
  const api = { saveWorkspace: vi.fn(() => save.promise), saveWorkspaceAs: vi.fn(() => saveAs.promise),
    restoreWorkspaceMainFile: vi.fn(() => restore.promise) } as unknown as WorkspacePersistenceApi
  const draftSave = deferred<WorkspaceSessionSaveResult>()
  const persistDraft = vi.fn(() => draftSave.promise)
  const onDraftConflict = vi.fn()
  const onSaveAs = vi.fn(), onRestored = vi.fn(), queue = createWorkspaceWriteQueue()
  const root = createRoot(document.createElement('div')); roots.push(root)
  function Harness() {
    controller = useWorkspaceDurability({ api, enabled: true, workspace: current, getCurrentWorkspace: () => current,
      activeRecentEntryKind: kind, recentEntry: kind === 'workspace' ? opened(current).recentEntry : null, diskWorkspaceRef: baseline,
      persistDraftWorkspace: persistDraft,
      onDraftConflictStateChange: onDraftConflict,
      writeQueue: queue, onSaveAsSuccess: onSaveAs, onMainFileRestored: onRestored })
    return null
  }
  await act(async () => root.render(<Harness />))
  const reopen = async (path = '/workspace') => {
    current = record('New lifetime', path); kind = 'workspace'
    await act(async () => { controller.acceptOpenedWorkspace(opened(current)); root.render(<Harness />) })
    return current
  }
  return { old, baseline, api, save, saveAs, restore, queue, reopen, onSaveAs, onRestored,
    draftSave, persistDraft, onDraftConflict, controller: () => controller }
}

for (const path of ['/workspace', '/other']) for (const outcome of ['saved', 'conflict', 'error'] as const) {
  test(`an old ${outcome} save cannot change the reopened ${path} baseline or issue`, async () => {
    const h = await setup()
    let pending!: Promise<boolean>
    await act(async () => { pending = h.controller().persistCurrent() })
    expect(h.api.saveWorkspace).toHaveBeenCalledOnce()
    const current = await h.reopen(path)
    await act(async () => {
      if (outcome === 'error') h.save.reject(new Error('Old disk error'))
      else if (outcome === 'conflict') h.save.resolve({ status: 'conflict', paths: [h.old.mainFilePath!] })
      else h.save.resolve({ status: 'saved', workspace: h.old })
      expect(await pending).toBe(false)
    })
    expect(h.baseline.current).toBe(current)
    expect(h.controller().issue).toBeNull()
  })
}

test('queued saves do not write into a new lifetime of the same workspace', async () => {
  const h = await setup(), held = deferred<void>()
  void h.queue.run(() => held.promise)
  let pending!: Promise<boolean>
  await act(async () => { pending = h.controller().persistCurrent() })
  const current = await h.reopen()
  h.save.resolve({ status: 'saved', workspace: h.old })
  await act(async () => { held.resolve(); expect(await pending).toBe(false) })
  expect(h.api.saveWorkspace).not.toHaveBeenCalled()
  expect(h.baseline.current).toBe(current)
})

test('a completed old Save As cannot navigate the newly opened workspace', async () => {
  const h = await setup()
  let pending!: Promise<boolean>
  await act(async () => { pending = h.controller().saveAs() })
  const current = await h.reopen()
  await act(async () => {
    h.saveAs.resolve({ status: 'saved', result: opened(record('Saved elsewhere', '/exported')) })
    expect(await pending).toBe(false)
  })
  expect(h.onSaveAs).not.toHaveBeenCalled()
  expect(h.baseline.current).toBe(current)
})

test('an old main-file restoration cannot clear the new workspace state', async () => {
  const h = await setup()
  await act(async () => { h.controller().markMainFileMissing(h.old.mainFilePath!) })
  let pending!: Promise<boolean>
  await act(async () => { pending = h.controller().save() })
  const current = await h.reopen()
  await act(async () => { h.restore.resolve({ status: 'restored', workspace: h.old }); expect(await pending).toBe(false) })
  expect(h.onRestored).not.toHaveBeenCalled()
  expect(h.baseline.current).toBe(current)
  expect(h.controller().issue).toBeNull()
})

for (const operation of ['prepareWorkspaceSwitch', 'prepareApplicationClose'] as const) {
  for (const outcome of ['conflict', 'error'] as const) test(`old session ${outcome} during ${operation} does not mark the new workspace`, async () => {
    const h = await setup(), session = deferred<unknown>()
    const persist = vi.fn(() => session.promise)
    let pending!: Promise<boolean>
    await act(async () => { pending = h.controller()[operation](persist) })
    expect(persist).toHaveBeenCalledOnce()
    const current = await h.reopen()
    await act(async () => {
      if (outcome === 'error') session.reject(new Error('Old session error'))
      else session.resolve({ status: 'conflict', rootPath: h.old.rootPath })
      expect(await pending).toBe(false)
    })
    expect(h.controller().issue).toBeNull()
    expect(h.baseline.current).toBe(current)
  })
}

for (const operation of ['saveAs', 'save'] as const) test(`queued ${operation} cannot open a dialog or restore a main in the next lifetime`, async () => {
  const h = await setup(), held = deferred<void>()
  void h.queue.run(() => held.promise)
  if (operation === 'save') await act(async () => { h.controller().markMainFileMissing(h.old.mainFilePath!) })
  let pending!: Promise<boolean>
  await act(async () => { pending = h.controller()[operation]() })
  await h.reopen()
  h.saveAs.resolve({ status: 'cancelled' })
  h.restore.resolve({ status: 'restored', workspace: h.old })
  await act(async () => { held.resolve(); expect(await pending).toBe(false) })
  expect(h.api.saveWorkspaceAs).not.toHaveBeenCalled()
  expect(h.api.restoreWorkspaceMainFile).not.toHaveBeenCalled()
})

for (const outcome of ['saved', 'conflict', 'error'] as const) test(`old Draft conflict resolution with ${outcome} cannot affect a new workspace`, async () => {
  const h = await setup(true)
  h.draftSave.resolve({ status: 'conflict', rootPath: h.old.rootPath })
  await act(async () => { expect(await h.controller().persistCurrent()).toBe(false) })
  const retry = deferred<WorkspaceSessionSaveResult>()
  h.persistDraft.mockReturnValueOnce(retry.promise)
  let pending!: Promise<boolean>
  await act(async () => { pending = h.controller().resolveConflictWithCurrent() })
  const current = await h.reopen()
  h.onDraftConflict.mockClear()
  await act(async () => {
    if (outcome === 'error') retry.reject(new Error('Old draft retry failed'))
    else if (outcome === 'saved') retry.resolve({ status: 'saved', workspace: h.old })
    else retry.resolve({ status: 'conflict', rootPath: h.old.rootPath })
    expect(await pending).toBe(false)
  })
  expect(h.onDraftConflict).not.toHaveBeenCalled()
  expect(h.baseline.current).toBe(current)
  expect(h.controller().issue).toBeNull()
})

for (const status of ['metadata-only', 'saved'] as const) test(`Draft explicit save requires persisted contents: ${status}`, async () => {
  const h = await setup(true)
  h.draftSave.resolve(status === 'saved' ? { status, workspace: h.old } : { status })
  await act(async () => { expect(await h.controller().persistCurrent()).toBe(status === 'saved') })
  expect(h.api.saveWorkspaceAs).not.toHaveBeenCalled()
})
