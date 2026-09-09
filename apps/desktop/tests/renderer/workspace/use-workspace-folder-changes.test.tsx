// @vitest-environment happy-dom

import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { createInitialEditorState } from '../../../../../packages/editor/src/editor/state'
import { useWorkspaceFolderChanges } from '../../../../../packages/editor/src/workspace/use-workspace-folder-changes'
import type {
  PersistedWorkspaceRecord,
  WorkspaceFolderChangedEvent,
  WorkspaceFolderRefreshResult,
  WorkspacePersistenceApi
} from '@tylina/editor-host/workspace-persistence'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

const roots: Array<ReturnType<typeof createRoot>> = []

afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()))
})

describe('workspace folder changes', () => {
  test('cancels an in-flight File refresh when the same root switches to Folder', async () => {
    const fileBaseline = createWorkspace('File baseline')
    const folderBaseline = {
      ...createWorkspace('Folder baseline'),
      diskRevision: 'folder'
    }
    const state = createInitialEditorState('Folder baseline')
    state.workspace = {
      ...state.workspace,
      rootPath: folderBaseline.rootPath,
      mainFilePath: folderBaseline.mainFilePath!,
      files: folderBaseline.files
    }
    state.activeSourceFilePath = folderBaseline.mainFilePath!
    let listener: ((event: WorkspaceFolderChangedEvent) => void) | null = null
    let resolveFileRefresh:
      ((result: WorkspaceFolderRefreshResult) => void) | null = null
    const refreshWorkspaceFolder = vi.fn()
      .mockImplementationOnce(() => new Promise<WorkspaceFolderRefreshResult>((resolve) => {
        resolveFileRefresh = resolve
      }))
      .mockResolvedValue({ status: 'available', workspace: fileBaseline })
    const api = {
      onWorkspaceFolderChanged: vi.fn((nextListener) => {
        listener = nextListener
        return () => undefined
      }),
      refreshWorkspaceFolder
    } as unknown as WorkspacePersistenceApi
    const diskWorkspaceRef = React.createRef<PersistedWorkspaceRecord>()
    diskWorkspaceRef.current = fileBaseline
    const onChange = vi.fn()
    const root = createRoot(document.createElement('div'))
    roots.push(root)

    function Harness({ scope }: { scope: 'file' | 'workspace' }): null {
      useWorkspaceFolderChanges({
        api,
        browsingWorkspaceRef: React.useRef(null),
        editorStateRef: React.useRef(state),
        diskWorkspaceRef,
        refreshGenerationRef: React.useRef(0),
        scope,
        waitForPendingWrites: () => Promise.resolve(),
        onChange,
        onMainFileMissing: vi.fn()
      })
      return null
    }

    await act(async () => root.render(<Harness scope="file" />))
    await act(async () => {
      listener?.({
        rootPath: fileBaseline.rootPath,
        changedPaths: [fileBaseline.mainFilePath!]
      })
      await Promise.resolve()
    })

    await act(async () => {
      diskWorkspaceRef.current = folderBaseline
      root.render(<Harness scope="workspace" />)
      await Promise.resolve()
    })
    await act(async () => {
      resolveFileRefresh?.({ status: 'available', workspace: fileBaseline })
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(refreshWorkspaceFolder).toHaveBeenCalledOnce()
    expect(onChange).not.toHaveBeenCalled()
  })

  test('retries a watcher read when a local save advances the disk baseline', async () => {
    const before = createWorkspace('Before')
    const saved = createWorkspace('Saved locally')
    const current = createWorkspace('Edited again')
    const state = createInitialEditorState('Edited again')
    state.workspace = {
      ...state.workspace,
      rootPath: current.rootPath,
      mainFilePath: current.mainFilePath!,
      files: current.files
    }
    state.activeSourceFilePath = current.mainFilePath!
    let listener: ((event: WorkspaceFolderChangedEvent) => void) | null = null
    let resolveFirstRefresh:
      ((result: WorkspaceFolderRefreshResult) => void) | null = null
    const refreshWorkspaceFolder = vi.fn()
      .mockImplementationOnce(() => new Promise<WorkspaceFolderRefreshResult>((resolve) => {
        resolveFirstRefresh = resolve
      }))
      .mockResolvedValueOnce({ status: 'available', workspace: saved })
    const api = {
      onWorkspaceFolderChanged: vi.fn((nextListener) => {
        listener = nextListener
        return () => undefined
      }),
      refreshWorkspaceFolder
    } as unknown as WorkspacePersistenceApi
    const diskWorkspaceRef = React.createRef<PersistedWorkspaceRecord>()
    diskWorkspaceRef.current = before
    const waitForPendingWrites = vi.fn().mockResolvedValue(undefined)
    const onChange = vi.fn()
    const root = createRoot(document.createElement('div'))
    roots.push(root)

    function Harness(): null {
      useWorkspaceFolderChanges({
        api,
        browsingWorkspaceRef: React.useRef(null),
        editorStateRef: React.useRef(state),
        diskWorkspaceRef,
        refreshGenerationRef: React.useRef(0),
        scope: 'workspace',
        waitForPendingWrites,
        onChange,
        onMainFileMissing: vi.fn()
      })
      return null
    }

    await act(async () => root.render(<Harness />))
    await act(async () => {
      listener?.({ rootPath: before.rootPath, changedPaths: [before.mainFilePath!] })
      await Promise.resolve()
    })
    expect(refreshWorkspaceFolder).toHaveBeenCalledOnce()

    await act(async () => {
      diskWorkspaceRef.current = saved
      resolveFirstRefresh?.({ status: 'available', workspace: before })
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(refreshWorkspaceFolder).toHaveBeenCalledTimes(2)
    expect(waitForPendingWrites).toHaveBeenCalled()
    expect(onChange).toHaveBeenCalledOnce()
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      previousDisk: saved,
      nextDisk: saved
    }))
  })

  test.each([false, true])('missing main notification distinguishes a pending canonical move: %s', async pendingMove => {
    const workspace = createWorkspace('Before')
    const state = createInitialEditorState('Before')
    state.workspace = {
      ...state.workspace,
      rootPath: workspace.rootPath,
      mainFilePath: workspace.mainFilePath!,
      files: workspace.files
    }
    state.activeSourceFilePath = workspace.mainFilePath!
    let listener: ((event: WorkspaceFolderChangedEvent) => void) | null = null
    const api = {
      onWorkspaceFolderChanged: vi.fn((nextListener) => {
        listener = nextListener
        return () => undefined
      }),
      refreshWorkspaceFolder: vi.fn().mockResolvedValue({
        status: 'main-missing',
        mainFilePath: workspace.mainFilePath
      })
    } as unknown as WorkspacePersistenceApi
    const diskWorkspaceRef = React.createRef<PersistedWorkspaceRecord>()
    const baseline = pendingMove ? { ...workspace, mainFilePath: '/workspace/previous.typ' } : workspace
    diskWorkspaceRef.current = baseline
    const onChange = vi.fn()
    const onMainFileMissing = vi.fn()
    const root = createRoot(document.createElement('div'))
    roots.push(root)

    function Harness(): null {
      useWorkspaceFolderChanges({
        api,
        browsingWorkspaceRef: React.useRef(null),
        editorStateRef: React.useRef(state),
        diskWorkspaceRef,
        refreshGenerationRef: React.useRef(0),
        scope: 'workspace',
        waitForPendingWrites: () => Promise.resolve(),
        onChange,
        onMainFileMissing
      })
      return null
    }

    await act(async () => root.render(<Harness />))
    await act(async () => {
      listener?.({ rootPath: workspace.rootPath, changedPaths: [workspace.mainFilePath!] })
      await Promise.resolve()
      await Promise.resolve()
    })

    if (pendingMove) expect(onMainFileMissing).not.toHaveBeenCalled()
    else expect(onMainFileMissing).toHaveBeenCalledWith({
      rootPath: workspace.rootPath,
      mainFilePath: workspace.mainFilePath
    })
    expect(onChange).not.toHaveBeenCalled()
    expect(diskWorkspaceRef.current).toBe(baseline)
  })
})

function createWorkspace(contents: string): PersistedWorkspaceRecord {
  const rootPath = '/workspace'
  const mainFilePath = `${rootPath}/main.typ`
  return {
    rootPath,
    mainFilePath,
    activeSourceFilePath: mainFilePath,
    files: {
      [mainFilePath]: { path: mainFilePath, contents }
    },
    resources: {}
  }
}
