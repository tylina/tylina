// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, test, vi } from 'vitest'
import type { PersistedWorkspaceRecord, WorkspacePersistenceApi } from '@tylina/editor-host/workspace-persistence'
import { useWorkspaceDurability, type WorkspaceDurabilityController } from '../../../../../packages/editor/src/workspace/use-workspace-durability'
import { createWorkspaceWriteQueue } from '../../../../../packages/editor/src/workspace/workspace-write-queue'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const roots: ReturnType<typeof createRoot>[] = []
afterEach(async () => { for (const root of roots.splice(0)) await act(async () => root.unmount()); vi.useRealTimers() })
const record = (text: string, main: string | null = '/workspace/main.typ'): PersistedWorkspaceRecord => ({
  rootPath: '/workspace', mainFilePath: main, activeSourceFilePath: main,
  files: { '/workspace/main.typ': { path: '/workspace/main.typ', contents: text } }, resources: {}
})
async function setup(initial = record('Before')) {
  const baseline = { current: record('Before') }, latest = { current: initial }
  const save = vi.fn(async (request: Parameters<WorkspacePersistenceApi['saveWorkspace']>[0]) => ({
    status: 'saved' as const, workspace: request.workspace
  }))
  const persistSession = vi.fn(async () => undefined), queue = createWorkspaceWriteQueue()
  let controller: WorkspaceDurabilityController
  const root = createRoot(document.createElement('div')); roots.push(root)
  function Harness() {
    controller = useWorkspaceDurability({ api: { saveWorkspace: save } as unknown as WorkspacePersistenceApi,
      enabled: true, workspace: latest.current, getCurrentWorkspace: () => latest.current,
      activeRecentEntryKind: 'workspace', recentEntry: { kind: 'workspace', rootPath: '/workspace',
        mainFilePath: initial.mainFilePath, label: 'Workspace', updatedAt: 1 },
      diskWorkspaceRef: baseline, writeQueue: queue, onSaveAsSuccess() {}, onMainFileRestored() {} })
    return null
  }
  await act(async () => root.render(<Harness />))
  return { latest, baseline, save, persistSession, controller: () => controller!,
    render: () => act(async () => root.render(<Harness />)) }
}

test('switching before React renders the last edit saves the current canonical contents', async () => {
  const h = await setup()
  expect(h.controller().hasUnsavedChanges).toBe(false)
  h.latest.current = record('Last synchronous edit')
  await act(async () => { expect(await h.controller().prepareWorkspaceSwitch(h.persistSession)).toBe(true) })
  expect(h.save).toHaveBeenCalledOnce()
  expect(h.baseline.current.files['/workspace/main.typ'].contents).toBe('Last synchronous edit')
  expect(h.persistSession).toHaveBeenCalledOnce()
})

test('a failed save of the last synchronous edit prevents switching and session persistence', async () => {
  const h = await setup()
  h.latest.current = record('Keep this edit')
  h.save.mockRejectedValueOnce(new Error('Disk unavailable'))
  await act(async () => { expect(await h.controller().prepareWorkspaceSwitch(h.persistSession)).toBe(false) })
  expect(h.persistSession).not.toHaveBeenCalled()
  expect(h.latest.current.files['/workspace/main.typ'].contents).toBe('Keep this edit')
  expect(h.baseline.current.files['/workspace/main.typ'].contents).toBe('Before')
  expect(h.controller().issue).toMatchObject({ kind: 'error', detail: 'Disk unavailable' })
})

test('clearing main keeps dirty contents visible and eligible for autosave', async () => {
  vi.useFakeTimers()
  const h = await setup(record('Edited before clearing main', null))
  expect(h.controller().hasUnsavedChanges).toBe(true)
  await act(async () => { await vi.advanceTimersByTimeAsync(500) })
  expect(h.save).toHaveBeenCalledOnce()
  expect(h.baseline.current).toEqual(h.latest.current)
  expect(h.baseline.current.mainFilePath).toBeNull()
  expect(h.controller().hasUnsavedChanges).toBe(false)
})

test('a clean no-main workspace does not write while a dirty one must save before switching', async () => {
  vi.useFakeTimers()
  const h = await setup(record('Before', null))
  expect(h.controller().hasUnsavedChanges).toBe(false)
  await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
  expect(h.save).not.toHaveBeenCalled()
  h.latest.current = record('Edit without main', null)
  await h.render()
  await act(async () => { expect(await h.controller().prepareWorkspaceSwitch(h.persistSession)).toBe(true) })
  expect(h.baseline.current.files['/workspace/main.typ'].contents).toBe('Edit without main')
})
