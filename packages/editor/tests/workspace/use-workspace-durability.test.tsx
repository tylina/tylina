// @vitest-environment happy-dom

import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type {
  PersistedRecentEntry,
  PersistedWorkspaceRecord,
  WorkspacePersistenceApi
} from '@tylina/editor-host/workspace-persistence'
import {
  useWorkspaceDurability,
  type WorkspaceDurabilityController
} from '../../src/workspace/use-workspace-durability'
import { createWorkspaceWriteQueue } from
  '../../src/workspace/workspace-write-queue'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

const roots: Array<ReturnType<typeof createRoot>> = []

afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()))
  vi.useRealTimers()
})

describe('workspace durability', () => {
  test('explicit Save reads synchronous source even before the next React render', async () => {
    const before = createWorkspace('Before')
    let latest = before
    const saveWorkspace = vi.fn(async (request) => ({ status: 'saved', workspace: request.workspace }))
    const api = { saveWorkspace } as unknown as WorkspacePersistenceApi
    const baseline = { current: before }
    const queue = createWorkspaceWriteQueue()
    let controller: WorkspaceDurabilityController
    const root = createRoot(document.createElement('div'))
    roots.push(root)
    function Harness() {
      controller = useWorkspaceDurability({ api, enabled: true, workspace: before,
        getCurrentWorkspace: () => latest, activeRecentEntryKind: 'file', recentEntry: createRecentEntry(),
        diskWorkspaceRef: baseline, writeQueue: queue, onSaveAsSuccess() {}, onMainFileRestored() {} })
      return null
    }
    await act(async () => root.render(<Harness />))
    latest = createWorkspace('Typed immediately before Save')
    await act(async () => { expect(await controller.save()).toBe(true) })
    expect(saveWorkspace).toHaveBeenCalledWith(expect.objectContaining({ workspace: latest, baseline: before }))
  })

  test('Agent persistence saves synchronous changes without using the render-time dirty flag or Save As', async () => {
    const before = createWorkspace('Before')
    let latest = before
    const saveWorkspace = vi.fn(async (request) => ({ status: 'saved', workspace: request.workspace }))
    const saveWorkspaceAs = vi.fn()
    let controller: WorkspaceDurabilityController
    const root = createRoot(document.createElement('div')); roots.push(root)
    function Harness() {
      controller = useWorkspaceDurability({ api: { saveWorkspace, saveWorkspaceAs } as unknown as WorkspacePersistenceApi,
        enabled: true, workspace: before, getCurrentWorkspace: () => latest, activeRecentEntryKind: 'file',
        recentEntry: createRecentEntry(), diskWorkspaceRef: { current: before }, writeQueue: createWorkspaceWriteQueue(),
        onSaveAsSuccess() {}, onMainFileRestored() {} })
      return null
    }
    await act(async () => root.render(<Harness />))
    expect(controller!.hasUnsavedChanges).toBe(false)
    latest = createWorkspace('Agent transaction before render')
    await act(async () => { expect(await controller.persistCurrent()).toBe(true) })
    expect(saveWorkspace).toHaveBeenCalledWith(expect.objectContaining({ workspace: latest, baseline: before }))
    expect(saveWorkspaceAs).not.toHaveBeenCalled()
  })

  test('Agent persistence saves drafts in place and reports draft conflicts without a Save As dialog', async () => {
    const draft = createWorkspace('Draft', undefined, '/drafts/current')
    const persistDraftWorkspace = vi.fn(async () => ({ status: 'conflict' as const, rootPath: draft.rootPath }))
    const saveWorkspaceAs = vi.fn(), onConflict = vi.fn()
    let controller: WorkspaceDurabilityController
    const root = createRoot(document.createElement('div')); roots.push(root)
    function Harness() {
      controller = useWorkspaceDurability({ api: { saveWorkspaceAs } as unknown as WorkspacePersistenceApi,
        enabled: true, workspace: draft, getCurrentWorkspace: () => draft, activeRecentEntryKind: 'untitled', recentEntry: null,
        diskWorkspaceRef: { current: draft }, writeQueue: createWorkspaceWriteQueue(), persistDraftWorkspace,
        onSaveAsSuccess() {}, onMainFileRestored() {}, onDraftConflictStateChange: onConflict })
      return null
    }
    await act(async () => root.render(<Harness />))
    await act(async () => { expect(await controller.persistCurrent()).toBe(false) })
    expect(persistDraftWorkspace).toHaveBeenCalledOnce()
    expect(saveWorkspaceAs).not.toHaveBeenCalled()
    expect(onConflict).toHaveBeenCalledWith(draft.rootPath, true)
  })

  test('does not postpone dirty source saves when preview or navigation refreshes the record', async () => {
    vi.useFakeTimers()
    const baseline = { current: createWorkspace('Before') }
    const saveWorkspace = vi.fn(async (request) => ({ status: 'saved', workspace: request.workspace }))
    const api = { saveWorkspace } as unknown as WorkspacePersistenceApi
    const queue = createWorkspaceWriteQueue()
    const root = createRoot(document.createElement('div'))
    roots.push(root)
    function Harness({ workspace }: { workspace: PersistedWorkspaceRecord }) {
      useWorkspaceDurability({ api, enabled: true, workspace, getCurrentWorkspace: () => workspace, activeRecentEntryKind: 'file',
        recentEntry: createRecentEntry(), diskWorkspaceRef: baseline, writeQueue: queue,
        onSaveAsSuccess() {}, onMainFileRestored() {} })
      return null
    }
    await act(async () => root.render(<Harness workspace={createWorkspace('After')} />))
    for (let index = 0; index < 6; index++) {
      await act(async () => { await vi.advanceTimersByTimeAsync(100) })
      await act(async () => root.render(<Harness workspace={createWorkspace('After')} />))
    }
    expect(saveWorkspace).toHaveBeenCalledOnce()
    expect(baseline.current.files['/workspace/main.typ'].contents).toBe('After')
  })

  test('does not replay a pending autosave after an explicit save advances the baseline', async () => {
    vi.useFakeTimers()
    const before = createWorkspace('Before')
    const edited = createWorkspace('Edited')
    const baseline = { current: before }
    let resolveSave: ((value: { status: 'saved'; workspace: PersistedWorkspaceRecord }) => void) | undefined
    let requestedWorkspace: PersistedWorkspaceRecord | undefined
    const saveWorkspace = vi.fn((request) => {
      requestedWorkspace = request.workspace
      return new Promise<{ status: 'saved'; workspace: PersistedWorkspaceRecord }>((resolve) => {
        resolveSave = resolve
      })
    })
    const writeQueue = createWorkspaceWriteQueue()
    let controller: WorkspaceDurabilityController
    const root = createRoot(document.createElement('div'))
    roots.push(root)
    function Harness() {
      controller = useWorkspaceDurability({
        api: { saveWorkspace } as unknown as WorkspacePersistenceApi,
        enabled: true,
        workspace: edited,
        getCurrentWorkspace: () => edited,
        activeRecentEntryKind: 'file',
        recentEntry: createRecentEntry(),
        diskWorkspaceRef: baseline,
        writeQueue,
        onSaveAsSuccess() {},
        onMainFileRestored() {}
      })
      return null
    }
    await act(async () => root.render(<Harness />))
    let explicitSave: Promise<boolean>
    await act(async () => {
      explicitSave = controller!.persistCurrent()
      await Promise.resolve()
      await vi.advanceTimersByTimeAsync(500)
      expect(saveWorkspace).toHaveBeenCalledOnce()
      resolveSave?.({ status: 'saved', workspace: requestedWorkspace! })
      expect(await explicitSave).toBe(true)
      await writeQueue.waitForIdle()
    })
    expect(saveWorkspace).toHaveBeenCalledOnce()
    expect(baseline.current.files['/workspace/main.typ'].contents).toBe('Edited')
  })

  test('clears a failed Draft save only after canonical contents are saved in the current workspace', async () => {
    const draft = createWorkspace('Current draft', undefined, '/drafts/current')
    const controllerRef: { current: WorkspaceDurabilityController | null } = { current: null }
    const root = createRoot(document.createElement('div'))
    roots.push(root)
    const baseline = { current: draft }
    const queue = createWorkspaceWriteQueue()
    function Harness(): null {
      controllerRef.current = useWorkspaceDurability({
        api: {} as WorkspacePersistenceApi, enabled: true, workspace: draft, getCurrentWorkspace: () => draft, activeRecentEntryKind: 'untitled',
        recentEntry: null, diskWorkspaceRef: baseline, writeQueue: queue,
        onSaveAsSuccess: () => undefined, onMainFileRestored: () => undefined
      })
      return null
    }
    await act(async () => root.render(<Harness />))
    await act(async () => controllerRef.current!.reportError(new Error('Storage unavailable')))
    await act(async () => {
      expect(await controllerRef.current!.prepareWorkspaceSwitch(async () => ({ status: 'metadata-only' }))).toBe(false)
      expect(await controllerRef.current!.prepareWorkspaceSwitch(async () => ({ status: 'saved', workspace: createWorkspace('Other') }))).toBe(false)
    })
    expect(controllerRef.current!.issue?.kind).toBe('error')
    await act(async () => {
      expect(await controllerRef.current!.prepareWorkspaceSwitch(async () => ({ status: 'saved', workspace: draft }))).toBe(true)
    })
    expect(controllerRef.current!.issue).toBeNull()
  })

  test('retains a Draft when its final session write conflicts during switching or closing', async () => {
    const draft = createWorkspace('Unsaved writing', undefined, '/drafts/current')
    const persistSession = vi.fn().mockResolvedValue({ status: 'conflict', rootPath: draft.rootPath })
    const controllerRef: { current: WorkspaceDurabilityController | null } = { current: null }
    const root = createRoot(document.createElement('div'))
    roots.push(root)
    function Harness(): null {
      controllerRef.current = useWorkspaceDurability({
        api: {} as WorkspacePersistenceApi, enabled: true, workspace: draft, getCurrentWorkspace: () => draft, activeRecentEntryKind: 'untitled',
        recentEntry: null, diskWorkspaceRef: { current: draft }, writeQueue: createWorkspaceWriteQueue(),
        onSaveAsSuccess: () => undefined, onMainFileRestored: () => undefined
      })
      return null
    }
    await act(async () => root.render(<Harness />))
    await act(async () => {
      expect(await controllerRef.current?.prepareWorkspaceSwitch(persistSession)).toBe(false)
      expect(await controllerRef.current?.prepareApplicationClose(persistSession)).toBe(false)
    })
    expect(controllerRef.current?.issue).toEqual({ kind: 'conflict', paths: [draft.rootPath] })
  })

  test('does not block leaving a Draft when its optional recent metadata is missing', async () => {
    const draft = createWorkspace('Draft contents', undefined, '/drafts/current')
    const persistSession = vi.fn().mockResolvedValue(undefined)
    const saveWorkspace = vi.fn()
    const controllerRef: { current: WorkspaceDurabilityController | null } = {
      current: null
    }
    const root = createRoot(document.createElement('div'))
    roots.push(root)

    function Harness(): null {
      controllerRef.current = useWorkspaceDurability({
        api: { saveWorkspace } as unknown as WorkspacePersistenceApi,
        enabled: true,
        workspace: draft, getCurrentWorkspace: () => draft,
        activeRecentEntryKind: 'untitled',
        recentEntry: null,
        diskWorkspaceRef: { current: null },
        writeQueue: createWorkspaceWriteQueue(),
        onSaveAsSuccess: () => undefined,
        onMainFileRestored: () => undefined
      })
      return null
    }

    await act(async () => root.render(<Harness />))
    await act(async () => {
      expect(await controllerRef.current?.prepareWorkspaceSwitch(persistSession)).toBe(true)
    })

    expect(persistSession).toHaveBeenCalledOnce()
    expect(saveWorkspace).not.toHaveBeenCalled()
  })

  test('saves a dirty standalone File when its optional recent metadata is missing', async () => {
    const baseline = createWorkspace('Before')
    const current = createWorkspace('After')
    const persistSession = vi.fn().mockResolvedValue(undefined)
    const saveWorkspace = vi.fn().mockResolvedValue({
      status: 'saved',
      workspace: current
    })
    const controllerRef: { current: WorkspaceDurabilityController | null } = {
      current: null
    }
    const root = createRoot(document.createElement('div'))
    roots.push(root)

    function Harness(): null {
      controllerRef.current = useWorkspaceDurability({
        api: { saveWorkspace } as unknown as WorkspacePersistenceApi,
        enabled: true,
        workspace: current, getCurrentWorkspace: () => current,
        activeRecentEntryKind: 'file',
        recentEntry: null,
        diskWorkspaceRef: { current: baseline },
        writeQueue: createWorkspaceWriteQueue(),
        onSaveAsSuccess: () => undefined,
        onMainFileRestored: () => undefined
      })
      return null
    }

    await act(async () => root.render(<Harness />))
    await act(async () => {
      expect(await controllerRef.current?.prepareWorkspaceSwitch(persistSession)).toBe(true)
    })

    expect(saveWorkspace).toHaveBeenCalledWith(expect.objectContaining({ scope: 'file' }))
    expect(persistSession).toHaveBeenCalledOnce()
  })

  test('does not report a local write confirmation as an external conflict', async () => {
    vi.useFakeTimers()
    const before = createWorkspace('Before', 'Original note')
    const firstEdit = createWorkspace('First edit', 'Original note')
    const secondEdit = createWorkspace('Second edit', 'Original note')
    const watcherSnapshot = createWorkspace('First edit', 'External note')
    let resolveSave:
      ((result: { status: 'saved'; workspace: PersistedWorkspaceRecord }) => void) | null = null
    const saveWorkspace = vi.fn(() => new Promise((resolve) => {
      resolveSave = resolve
    }))
    const api = { saveWorkspace } as unknown as WorkspacePersistenceApi
    const diskWorkspaceRef = { current: before }
    const writeQueue = createWorkspaceWriteQueue()
    const controllerRef: { current: WorkspaceDurabilityController | null } = {
      current: null
    }
    const root = createRoot(document.createElement('div'))
    roots.push(root)

    function Harness({ workspace }: { workspace: PersistedWorkspaceRecord }): null {
      controllerRef.current = useWorkspaceDurability({
        api,
        enabled: true,
        workspace, getCurrentWorkspace: () => workspace,
        activeRecentEntryKind: 'file',
        recentEntry: createRecentEntry(),
        diskWorkspaceRef,
        writeQueue,
        onSaveAsSuccess: () => undefined,
        onMainFileRestored: () => undefined
      })
      return null
    }

    await act(async () => root.render(<Harness workspace={firstEdit} />))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })
    expect(saveWorkspace).toHaveBeenCalledOnce()

    await act(async () => root.render(<Harness workspace={secondEdit} />))
    const pendingWrites = writeQueue.waitForIdle()
    let writesSettled = false
    void pendingWrites.then(() => {
      writesSettled = true
    })
    await act(async () => {
      await Promise.resolve()
    })
    expect(writesSettled).toBe(false)

    await act(async () => {
      resolveSave?.({ status: 'saved', workspace: watcherSnapshot })
      await pendingWrites
    })

    let conflicts: string[] = []
    await act(async () => {
      conflicts = controllerRef.current?.acceptDiskSnapshot(secondEdit, watcherSnapshot) ?? []
    })

    expect(conflicts).toEqual([])
    expect(controllerRef.current?.issue).toBeNull()
    expect(diskWorkspaceRef.current).toBe(watcherSnapshot)
  })

  test('suspends autosave while missing and restores only through explicit Save', async () => {
    vi.useFakeTimers()
    const baseline = createWorkspace('Before')
    const current = createWorkspace('Edited while missing')
    const restoreWorkspaceMainFile = vi.fn().mockResolvedValue({
      status: 'restored',
      workspace: current
    })
    const saveWorkspace = vi.fn()
    const onMainFileRestored = vi.fn()
    const api = {
      restoreWorkspaceMainFile,
      saveWorkspace
    } as unknown as WorkspacePersistenceApi
    const diskWorkspaceRef = { current: baseline }
    const writeQueue = createWorkspaceWriteQueue()
    const controllerRef: { current: WorkspaceDurabilityController | null } = {
      current: null
    }
    const root = createRoot(document.createElement('div'))
    roots.push(root)

    function Harness(): null {
      controllerRef.current = useWorkspaceDurability({
        api,
        enabled: true,
        workspace: current, getCurrentWorkspace: () => current,
        activeRecentEntryKind: 'file',
        recentEntry: createRecentEntry(),
        diskWorkspaceRef,
        writeQueue,
        onSaveAsSuccess: () => undefined,
        onMainFileRestored
      })
      return null
    }

    await act(async () => root.render(<Harness />))
    await act(async () => controllerRef.current?.markMainFileMissing(current.mainFilePath!))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000)
    })

    expect(controllerRef.current?.issue).toEqual({
      kind: 'missing',
      paths: [current.mainFilePath]
    })
    expect(saveWorkspace).not.toHaveBeenCalled()
    expect(await controllerRef.current?.prepareWorkspaceSwitch(vi.fn())).toBe(false)
    expect(restoreWorkspaceMainFile).not.toHaveBeenCalled()

    await act(async () => {
      expect(await controllerRef.current?.save()).toBe(true)
    })

    expect(restoreWorkspaceMainFile).toHaveBeenCalledWith({
      workspace: expect.objectContaining({ rootPath: current.rootPath }),
      baseline: expect.objectContaining({ rootPath: baseline.rootPath }),
      scope: 'file'
    })
    expect(onMainFileRestored).toHaveBeenCalledWith(current.rootPath)
    expect(controllerRef.current?.issue).toBeNull()
    expect(diskWorkspaceRef.current).toEqual(current)
  })

  test('keeps a newer missing state when an older autosave resolves late', async () => {
    vi.useFakeTimers()
    const baseline = createWorkspace('Before')
    const current = createWorkspace('Edited')
    let resolveSave: ((value: {
      status: 'conflict'
      paths: string[]
    }) => void) | null = null
    const saveWorkspace = vi.fn(() => new Promise((resolve) => {
      resolveSave = resolve
    }))
    const api = {
      saveWorkspace
    } as unknown as WorkspacePersistenceApi
    const writeQueue = createWorkspaceWriteQueue()
    const controllerRef: { current: WorkspaceDurabilityController | null } = {
      current: null
    }
    const root = createRoot(document.createElement('div'))
    roots.push(root)

    function Harness(): null {
      controllerRef.current = useWorkspaceDurability({
        api,
        enabled: true,
        workspace: current, getCurrentWorkspace: () => current,
        activeRecentEntryKind: 'file',
        recentEntry: createRecentEntry(),
        diskWorkspaceRef: { current: baseline },
        writeQueue,
        onSaveAsSuccess: () => undefined,
        onMainFileRestored: () => undefined
      })
      return null
    }

    await act(async () => root.render(<Harness />))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })
    expect(saveWorkspace).toHaveBeenCalledOnce()

    await act(async () => {
      controllerRef.current?.markMainFileMissing(current.mainFilePath!)
      resolveSave?.({
        status: 'conflict',
        paths: [current.mainFilePath!]
      })
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(controllerRef.current?.issue).toEqual({
      kind: 'missing',
      paths: [current.mainFilePath]
    })
  })

  test('uses a recovered in-memory workspace as the missing-file baseline', async () => {
    const current = createWorkspace('Recovered from history')
    const diskWorkspaceRef: { current: PersistedWorkspaceRecord | null } = {
      current: null
    }
    const writeQueue = createWorkspaceWriteQueue()
    const controllerRef: { current: WorkspaceDurabilityController | null } = {
      current: null
    }
    const root = createRoot(document.createElement('div'))
    roots.push(root)

    function Harness(): null {
      controllerRef.current = useWorkspaceDurability({
        api: {} as WorkspacePersistenceApi,
        enabled: true,
        workspace: current, getCurrentWorkspace: () => current,
        activeRecentEntryKind: 'file',
        recentEntry: createRecentEntry(),
        diskWorkspaceRef,
        writeQueue,
        onSaveAsSuccess: () => undefined,
        onMainFileRestored: () => undefined
      })
      return null
    }

    await act(async () => root.render(<Harness />))
    await act(async () => {
      controllerRef.current?.markMainFileMissing(current.mainFilePath!)
    })

    expect(diskWorkspaceRef.current).toBe(current)
    expect(controllerRef.current?.issue?.kind).toBe('missing')
  })

  test('overwrites the accepted external baseline only after choosing current changes', async () => {
    const baseline = createWorkspace('Before')
    const current = createWorkspace('Current edit')
    const external = createWorkspace('External edit')
    const saveWorkspace = vi.fn().mockResolvedValue({
      status: 'saved',
      workspace: current
    })
    const diskWorkspaceRef = { current: baseline }
    const controllerRef: { current: WorkspaceDurabilityController | null } = {
      current: null
    }
    const root = createRoot(document.createElement('div'))
    roots.push(root)

    function Harness(): null {
      controllerRef.current = useWorkspaceDurability({
        api: { saveWorkspace } as unknown as WorkspacePersistenceApi,
        enabled: true,
        workspace: current, getCurrentWorkspace: () => current,
        activeRecentEntryKind: 'file',
        recentEntry: createRecentEntry(),
        diskWorkspaceRef,
        writeQueue: createWorkspaceWriteQueue(),
        onSaveAsSuccess: () => undefined,
        onMainFileRestored: () => undefined
      })
      return null
    }

    await act(async () => root.render(<Harness />))
    await act(async () => {
      expect(controllerRef.current?.acceptDiskSnapshot(current, external))
        .toEqual([current.mainFilePath])
    })
    await act(async () => {
      expect(await controllerRef.current?.resolveConflictWithCurrent()).toBe(true)
    })

    expect(saveWorkspace).toHaveBeenCalledWith({
      workspace: expect.objectContaining({ files: current.files }),
      baseline: expect.objectContaining({ files: external.files }),
      scope: 'file'
    })
    expect(controllerRef.current?.issue).toBeNull()
    expect(diskWorkspaceRef.current).toBe(current)
  })

  test('takes the external conflict version without writing over it', async () => {
    const baseline = createWorkspace('Before')
    const current = createWorkspace('Current edit', 'Local-only note')
    const external = createWorkspace('External edit', 'Local-only note')
    const saveWorkspace = vi.fn()
    const onAcceptExternalVersion = vi.fn()
    const diskWorkspaceRef = { current: baseline }
    const controllerRef: { current: WorkspaceDurabilityController | null } = {
      current: null
    }
    const root = createRoot(document.createElement('div'))
    roots.push(root)

    function Harness(): null {
      controllerRef.current = useWorkspaceDurability({
        api: { saveWorkspace } as unknown as WorkspacePersistenceApi,
        enabled: true,
        workspace: current, getCurrentWorkspace: () => current,
        activeRecentEntryKind: 'file',
        recentEntry: createRecentEntry(),
        diskWorkspaceRef,
        writeQueue: createWorkspaceWriteQueue(),
        onSaveAsSuccess: () => undefined,
        onMainFileRestored: () => undefined,
        onAcceptExternalVersion
      })
      return null
    }

    await act(async () => root.render(<Harness />))
    await act(async () => {
      controllerRef.current?.acceptDiskSnapshot(current, external)
    })
    await act(async () => {
      expect(controllerRef.current?.resolveConflictWithExternal()).toBe(true)
    })

    expect(onAcceptExternalVersion).toHaveBeenCalledWith(
      expect.objectContaining({
        files: expect.objectContaining({
          [current.mainFilePath!]: expect.objectContaining({
            contents: 'External edit'
          })
        })
      }),
      [current.mainFilePath]
    )
    expect(saveWorkspace).not.toHaveBeenCalled()
    expect(controllerRef.current?.issue).toBeNull()
    expect(diskWorkspaceRef.current).toBe(external)
  })

  test('uses the Draft write pipeline when choosing current changes', async () => {
    const baseline = createWorkspace('Before', undefined, '/drafts/current')
    const current = createWorkspace('Current edit', undefined, '/drafts/current')
    const external = createWorkspace('External edit', undefined, '/drafts/current')
    const persistDraftWorkspace = vi.fn().mockResolvedValue({
      status: 'saved',
      workspace: current
    })
    const onDraftConflictStateChange = vi.fn()
    const diskWorkspaceRef = { current: baseline }
    const controllerRef: { current: WorkspaceDurabilityController | null } = {
      current: null
    }
    const root = createRoot(document.createElement('div'))
    roots.push(root)

    function Harness(): null {
      controllerRef.current = useWorkspaceDurability({
        api: {} as WorkspacePersistenceApi,
        enabled: true,
        workspace: current, getCurrentWorkspace: () => current,
        activeRecentEntryKind: 'untitled',
        recentEntry: null,
        diskWorkspaceRef,
        writeQueue: createWorkspaceWriteQueue(),
        onSaveAsSuccess: () => undefined,
        onMainFileRestored: () => undefined,
        persistDraftWorkspace,
        onDraftConflictStateChange
      })
      return null
    }

    await act(async () => root.render(<Harness />))
    await act(async () => {
      controllerRef.current?.acceptDiskSnapshot(current, external)
    })
    await act(async () => {
      expect(await controllerRef.current?.resolveConflictWithCurrent()).toBe(true)
    })

    expect(onDraftConflictStateChange).toHaveBeenCalledWith(
      current.rootPath,
      false
    )
    expect(persistDraftWorkspace).toHaveBeenCalledOnce()
    expect(controllerRef.current?.issue).toBeNull()
    expect(diskWorkspaceRef.current).toBe(current)
  })

  test('keeps both Draft versions when the chosen current write conflicts again', async () => {
    const baseline = createWorkspace('Before', undefined, '/drafts/current')
    const current = createWorkspace('Current edit', undefined, '/drafts/current')
    const external = createWorkspace('External edit', undefined, '/drafts/current')
    const persistDraftWorkspace = vi.fn().mockResolvedValue({
      status: 'conflict',
      rootPath: current.rootPath
    })
    const onDraftConflictStateChange = vi.fn()
    const controllerRef: { current: WorkspaceDurabilityController | null } = {
      current: null
    }
    const root = createRoot(document.createElement('div'))
    roots.push(root)

    function Harness(): null {
      controllerRef.current = useWorkspaceDurability({
        api: {} as WorkspacePersistenceApi,
        enabled: true,
        workspace: current, getCurrentWorkspace: () => current,
        activeRecentEntryKind: 'untitled',
        recentEntry: null,
        diskWorkspaceRef: { current: baseline },
        writeQueue: createWorkspaceWriteQueue(),
        onSaveAsSuccess: () => undefined,
        onMainFileRestored: () => undefined,
        persistDraftWorkspace,
        onDraftConflictStateChange
      })
      return null
    }

    await act(async () => root.render(<Harness />))
    await act(async () => {
      controllerRef.current?.acceptDiskSnapshot(current, external)
    })
    await act(async () => {
      expect(await controllerRef.current?.resolveConflictWithCurrent()).toBe(false)
    })

    expect(onDraftConflictStateChange.mock.calls).toEqual([
      [current.rootPath, false],
      [current.rootPath, true]
    ])
    expect(controllerRef.current?.issue).toEqual({
      kind: 'conflict',
      paths: [current.mainFilePath]
    })
  })
})

function createWorkspace(
  contents: string,
  noteContents?: string,
  rootPath = '/workspace'
): PersistedWorkspaceRecord {
  const mainFilePath = `${rootPath}/main.typ`
  const noteFilePath = `${rootPath}/note.typ`
  return {
    rootPath,
    mainFilePath,
    activeSourceFilePath: mainFilePath,
    files: {
      [mainFilePath]: { path: mainFilePath, contents },
      ...(noteContents === undefined
        ? {}
        : { [noteFilePath]: { path: noteFilePath, contents: noteContents } })
    },
    resources: {}
  }
}

function createRecentEntry(): PersistedRecentEntry {
  return {
    kind: 'file',
    rootPath: '/workspace/main.typ',
    mainFilePath: '/workspace/main.typ',
    label: 'main.typ',
    updatedAt: 1
  }
}
