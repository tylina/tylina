// @vitest-environment happy-dom

import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type {
  PersistedRecentEntry,
  PersistedWorkspaceRecord,
  WorkspacePersistenceApi
} from '../../../src/shared/workspace-persistence'
import {
  useWorkspaceDurability,
  type WorkspaceDurabilityController
} from '../../../src/renderer/src/workspace/use-workspace-durability'
import { createWorkspaceWriteQueue } from
  '../../../src/renderer/src/workspace/workspace-write-queue'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

const roots: Array<ReturnType<typeof createRoot>> = []

afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()))
  vi.useRealTimers()
})

describe('workspace durability', () => {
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
        workspace: draft,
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
        workspace: current,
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
        workspace,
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
        workspace: current,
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
        workspace: current,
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
        workspace: current,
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
