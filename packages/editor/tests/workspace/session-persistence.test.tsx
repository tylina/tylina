// @vitest-environment happy-dom

import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type {
  PersistedRecentEntry,
  PersistedWorkspaceRecord,
  WorkspaceFolderRefreshResult,
  WorkspacePersistenceApi
} from '@tylina/editor-host/workspace-persistence'
import { createInitialEditorState } from '../../src/editor/state'
import {
  useInitializeWorkspaceDiskBaseline,
  usePersistWorkspaceSession
} from '../../src/workspace/session-persistence'
import { createWorkspaceWriteQueue } from
  '../../src/workspace/workspace-write-queue'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

const roots: Array<ReturnType<typeof createRoot>> = []

afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()))
})

describe('workspace disk baseline initialization', () => {
  test('persists a new draft before retrying its missing physical baseline', async () => {
    const workspace = createDraftRecord()
    const state = createInitialEditorState('')
    state.workspace = {
      ...state.workspace,
      rootPath: workspace.rootPath,
      mainFilePath: workspace.mainFilePath!,
      files: workspace.files
    }
    state.activeSourceFilePath = workspace.activeSourceFilePath!
    const refreshWorkspaceFolder = vi.fn()
      .mockResolvedValueOnce({
        status: 'main-missing',
        mainFilePath: workspace.mainFilePath
      })
      .mockResolvedValueOnce({ status: 'available', workspace })
    const persistDraftWorkspace = vi.fn().mockResolvedValue(undefined)
    const acceptDiskSnapshot = vi.fn()
    const api = { refreshWorkspaceFolder } as unknown as WorkspacePersistenceApi
    const container = document.createElement('div')
    const root = createRoot(container)
    roots.push(root)

    function Harness(): null {
      useInitializeWorkspaceDiskBaseline({
        api,
        enabled: true,
        currentRecentEntry: createDraftRecentEntry(),
        currentWorkspace: workspace,
        diskWorkspaceRef: React.useRef(null),
        browsingWorkspaceRef: React.useRef(null),
        editorStateRef: React.useRef(state),
        workspaceFolderPathsRef: React.useRef([]),
        waitForPendingWrites: () => Promise.resolve(),
        acceptDiskSnapshot,
        persistDraftWorkspace,
        onMainFileMissing: vi.fn()
      })
      return null
    }

    await act(async () => {
      root.render(<Harness />)
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(refreshWorkspaceFolder).toHaveBeenCalledTimes(2)
    expect(persistDraftWorkspace).toHaveBeenCalledOnce()
    expect(acceptDiskSnapshot).toHaveBeenCalledWith(
      expect.objectContaining({ rootPath: workspace.rootPath }),
      workspace
    )
  })

  test('retries an initial read when a local Draft save advances the baseline', async () => {
    const before = createDraftRecord()
    const workspace = {
      ...before,
      files: {
        [before.mainFilePath!]: {
          path: before.mainFilePath!,
          contents: '= Edited before initial refresh\n'
        }
      }
    }
    const state = createInitialEditorState('')
    state.workspace = {
      ...state.workspace,
      rootPath: workspace.rootPath,
      mainFilePath: workspace.mainFilePath!,
      files: workspace.files
    }
    state.activeSourceFilePath = workspace.activeSourceFilePath!
    let finishFirstRead:
      ((result: WorkspaceFolderRefreshResult) => void) | null = null
    const refreshWorkspaceFolder = vi.fn()
      .mockImplementationOnce(() => new Promise<WorkspaceFolderRefreshResult>((resolve) => {
        finishFirstRead = resolve
      }))
      .mockResolvedValueOnce({ status: 'available', workspace })
    const api = { refreshWorkspaceFolder } as unknown as WorkspacePersistenceApi
    const diskWorkspaceRef: { current: PersistedWorkspaceRecord | null } = {
      current: null
    }
    const acceptDiskSnapshot = vi.fn()
    const root = createRoot(document.createElement('div'))
    roots.push(root)

    function Harness(): null {
      useInitializeWorkspaceDiskBaseline({
        api,
        enabled: true,
        currentRecentEntry: createDraftRecentEntry(),
        currentWorkspace: workspace,
        diskWorkspaceRef,
        browsingWorkspaceRef: React.useRef(null),
        editorStateRef: React.useRef(state),
        workspaceFolderPathsRef: React.useRef([]),
        waitForPendingWrites: () => Promise.resolve(),
        acceptDiskSnapshot,
        persistDraftWorkspace: vi.fn(),
        onMainFileMissing: vi.fn()
      })
      return null
    }

    await act(async () => {
      root.render(<Harness />)
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(refreshWorkspaceFolder).toHaveBeenCalledOnce()

    await act(async () => {
      diskWorkspaceRef.current = workspace
      finishFirstRead?.({ status: 'available', workspace: before })
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(refreshWorkspaceFolder).toHaveBeenCalledTimes(2)
    expect(acceptDiskSnapshot).toHaveBeenCalledOnce()
    expect(acceptDiskSnapshot).toHaveBeenCalledWith(
      expect.objectContaining({
        rootPath: workspace.rootPath,
        files: workspace.files
      }),
      workspace
    )
  })

  test('keeps session metadata saving while omitting conflicted draft contents', async () => {
    const workspace = createDraftRecord()
    const state = createInitialEditorState('')
    state.workspace = {
      ...state.workspace,
      rootPath: workspace.rootPath,
      mainFilePath: workspace.mainFilePath!,
      files: workspace.files
    }
    state.activeSourceFilePath = workspace.activeSourceFilePath!
    const saveSession = vi.fn().mockResolvedValue({ status: 'metadata-only' })
    const api = { saveSession } as unknown as WorkspacePersistenceApi
    const container = document.createElement('div')
    const root = createRoot(container)
    roots.push(root)
    let persistNow: ReturnType<typeof usePersistWorkspaceSession> | null = null
    const writeQueue = createWorkspaceWriteQueue()

    function Harness(): null {
      persistNow = usePersistWorkspaceSession({
        api,
        enabled: true,
        editorStateRef: React.useRef(state),
        browsingWorkspaceRef: React.useRef(null),
        diskWorkspaceRef: React.useRef(workspace),
        writeQueue,
        canPersistDraftContents: () => false,
        workspaceRecentEntriesRef: React.useRef([createDraftRecentEntry()]),
        workspaceFolderPathsRef: React.useRef([]),
        removedRecentEntryIdsRef: React.useRef(new Set()),
        sidebarCollapsed: false,
        changeToken: state.workspace
      })
      return null
    }

    await act(async () => root.render(<Harness />))
    await act(async () => {
      await persistNow?.()
    })

    expect(saveSession).toHaveBeenCalledWith(expect.not.objectContaining({
      draftWorkspace: expect.anything()
    }))
  })

  test('advances the Draft disk baseline only after main confirms the write', async () => {
    const baseline = createDraftRecord()
    const workspace = {
      ...baseline,
      files: {
        [baseline.mainFilePath!]: {
          path: baseline.mainFilePath!,
          contents: '= Edited Draft\n'
        }
      }
    }
    const state = createInitialEditorState('')
    state.workspace = {
      ...state.workspace,
      rootPath: workspace.rootPath,
      mainFilePath: workspace.mainFilePath!,
      files: workspace.files
    }
    state.activeSourceFilePath = workspace.activeSourceFilePath!
    let finishSave:
      ((result: { status: 'saved'; workspace: PersistedWorkspaceRecord }) => void) | null = null
    const saveSession = vi.fn(() => new Promise((resolve) => {
      finishSave = resolve
    }))
    const api = { saveSession } as unknown as WorkspacePersistenceApi
    const diskWorkspaceRef = { current: baseline }
    const writeQueue = createWorkspaceWriteQueue()
    const root = createRoot(document.createElement('div'))
    roots.push(root)
    let persistNow: ReturnType<typeof usePersistWorkspaceSession> | null = null

    function Harness(): null {
      persistNow = usePersistWorkspaceSession({
        api,
        enabled: true,
        editorStateRef: React.useRef(state),
        browsingWorkspaceRef: React.useRef(null),
        diskWorkspaceRef,
        writeQueue,
        canPersistDraftContents: () => true,
        workspaceRecentEntriesRef: React.useRef([createDraftRecentEntry()]),
        workspaceFolderPathsRef: React.useRef([]),
        removedRecentEntryIdsRef: React.useRef(new Set()),
        sidebarCollapsed: false,
        changeToken: state.workspace
      })
      return null
    }

    await act(async () => root.render(<Harness />))
    let pending: ReturnType<ReturnType<typeof usePersistWorkspaceSession>> | undefined
    await act(async () => {
      pending = persistNow?.()
      await Promise.resolve()
    })
    expect(diskWorkspaceRef.current).toBe(baseline)

    await act(async () => {
      finishSave?.({ status: 'saved', workspace })
      await pending
    })

    expect(diskWorkspaceRef.current).toBe(workspace)
  })

  test('reads the latest Draft only when a queued session save begins', async () => {
    const before = createDraftRecord()
    const latest = {
      ...before,
      files: {
        [before.mainFilePath!]: {
          path: before.mainFilePath!,
          contents: '= Latest Draft\n'
        }
      }
    }
    const beforeState = createInitialEditorState('')
    beforeState.workspace = {
      ...beforeState.workspace,
      rootPath: before.rootPath,
      mainFilePath: before.mainFilePath!,
      files: before.files
    }
    beforeState.activeSourceFilePath = before.activeSourceFilePath!
    const latestState = {
      ...beforeState,
      workspace: {
        ...beforeState.workspace,
        files: latest.files
      }
    }
    const editorStateRef = { current: beforeState }
    const saveSession = vi.fn().mockResolvedValue({ status: 'metadata-only' })
    const api = { saveSession } as unknown as WorkspacePersistenceApi
    const writeQueue = createWorkspaceWriteQueue()
    let releaseQueue: (() => void) | undefined
    void writeQueue.run(() => new Promise<void>((resolve) => {
      releaseQueue = resolve
    }))
    const root = createRoot(document.createElement('div'))
    roots.push(root)
    let persistNow: ReturnType<typeof usePersistWorkspaceSession> | null = null

    function Harness(): null {
      persistNow = usePersistWorkspaceSession({
        api,
        enabled: true,
        editorStateRef,
        browsingWorkspaceRef: React.useRef(null),
        diskWorkspaceRef: React.useRef(before),
        writeQueue,
        canPersistDraftContents: () => true,
        workspaceRecentEntriesRef: React.useRef([createDraftRecentEntry()]),
        workspaceFolderPathsRef: React.useRef([]),
        removedRecentEntryIdsRef: React.useRef(new Set()),
        sidebarCollapsed: false,
        changeToken: beforeState.workspace
      })
      return null
    }

    await act(async () => root.render(<Harness />))
    let pending: ReturnType<ReturnType<typeof usePersistWorkspaceSession>> | undefined
    await act(async () => {
      pending = persistNow?.()
      await Promise.resolve()
      editorStateRef.current = latestState
      releaseQueue?.()
      await pending
    })

    expect(saveSession).toHaveBeenCalledWith(expect.objectContaining({
      draftWorkspace: expect.objectContaining({ files: latest.files })
    }))
  })
})

function createDraftRecord(): PersistedWorkspaceRecord {
  const rootPath = '/drafts/review'
  const mainFilePath = `${rootPath}/main.typ`
  return {
    rootPath,
    mainFilePath,
    activeSourceFilePath: mainFilePath,
    files: {
      [mainFilePath]: { path: mainFilePath, contents: '= Draft\n' }
    },
    resources: {}
  }
}

function createDraftRecentEntry(): PersistedRecentEntry {
  return {
    kind: 'untitled',
    rootPath: '/drafts/review',
    mainFilePath: '/drafts/review/main.typ',
    label: 'Review',
    updatedAt: 1
  }
}
