// @vitest-environment happy-dom

import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { createInitialEditorState } from '../../../src/renderer/src/editor/state'
import { useWorkspaceFolderChanges } from '../../../src/renderer/src/workspace/use-workspace-folder-changes'
import type {
  PersistedWorkspaceRecord,
  WorkspaceFolderChangedEvent,
  WorkspacePersistenceApi
} from '../../../src/shared/workspace-persistence'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

const roots: Array<ReturnType<typeof createRoot>> = []

afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()))
})

describe('workspace folder changes', () => {
  test('reports a missing main file without replacing the accepted disk baseline', async () => {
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
    diskWorkspaceRef.current = workspace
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

    expect(onMainFileMissing).toHaveBeenCalledWith({
      rootPath: workspace.rootPath,
      mainFilePath: workspace.mainFilePath
    })
    expect(onChange).not.toHaveBeenCalled()
    expect(diskWorkspaceRef.current).toBe(workspace)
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
