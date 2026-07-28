// @vitest-environment happy-dom

import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type {
  PersistedRecentEntry,
  PersistedWorkspaceRecord,
  WorkspacePersistenceApi
} from '../../../src/shared/workspace-persistence'
import { createInitialEditorState } from '../../../src/renderer/src/editor/state'
import {
  useInitializeWorkspaceDiskBaseline,
  usePersistWorkspaceSession
} from '../../../src/renderer/src/workspace/session-persistence'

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
    const saveSession = vi.fn().mockResolvedValue(undefined)
    const api = { saveSession } as unknown as WorkspacePersistenceApi
    const container = document.createElement('div')
    const root = createRoot(container)
    roots.push(root)
    let persistNow: (() => Promise<void>) | null = null

    function Harness(): null {
      persistNow = usePersistWorkspaceSession({
        api,
        enabled: true,
        editorStateRef: React.useRef(state),
        browsingWorkspaceRef: React.useRef(null),
        diskWorkspaceRef: React.useRef(workspace),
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
