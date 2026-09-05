// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test } from 'vitest'

import { createWorkspaceState, type WorkspaceState } from '@tylina/document-intelligence'
import type { PersistedRecentEntry } from '@tylina/editor-host/workspace-persistence'
import {
  useWorkspaceSidebarModel,
  type ResolveWorkspaceFileSearchContent
} from '../../../../../packages/editor/src/workspace/use-sidebar-model'
import type { WorkspaceSidebarModel } from '../../../../../packages/editor/src/workspace/ui-model'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

const recentEntries: PersistedRecentEntry[] = []
const workspaceFolderPaths: string[] = []
const documentFileNavigationPolicy = {
  focusFilePath: null,
  visibilityOverrides: {}
}

describe('workspace sidebar model hook', () => {
  let root: Root | null = null
  let container: HTMLDivElement | null = null
  let currentResult: {
    model: WorkspaceSidebarModel
    resolveFileSearchContent: ResolveWorkspaceFileSearchContent
  } | null = null

  afterEach(async () => {
    if (root) {
      await act(async () => root?.unmount())
    }
    container?.remove()
    root = null
    container = null
    currentResult = null
  })

  test('retains the structural tree while exposing current text search contents', async () => {
    const mainFilePath = '/project/main.typ'
    const firstWorkspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath,
      rootAccess: 'filesystem',
      filePaths: [mainFilePath],
      files: { [mainFilePath]: '= First\n' }
    })

    await renderHarness(firstWorkspace)
    const firstResult = currentResult
    expect(firstResult).not.toBeNull()

    const nextWorkspace: WorkspaceState = {
      ...firstWorkspace,
      files: {
        [mainFilePath]: {
          path: mainFilePath,
          contents: '= Second\n'
        }
      },
      sourceRevision: 1
    }
    await renderHarness(nextWorkspace)

    expect(currentResult?.model).toBe(firstResult?.model)
    expect(
      currentResult?.resolveFileSearchContent('/project', mainFilePath)
    ).toBe('= Second\n')
  })

  test('updates presentation flags without rebuilding the structural tree', async () => {
    const mainFilePath = '/project/main.typ'
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath,
      rootAccess: 'filesystem',
      filePaths: [mainFilePath],
      files: { [mainFilePath]: '= Document\n' }
    })

    await renderHarness(workspace, {
      isCollapsed: false,
      activeWorkspaceHasUnsavedChanges: false
    })
    const firstResult = currentResult
    const firstTreeItems = firstResult?.model.workspaces[0]?.treeItems

    await renderHarness(workspace, {
      isCollapsed: true,
      activeWorkspaceHasUnsavedChanges: true
    })

    expect(currentResult?.model).not.toBe(firstResult?.model)
    expect(currentResult?.model.isCollapsed).toBe(true)
    expect(currentResult?.model.workspaces[0]?.hasUnsavedChanges).toBe(true)
    expect(currentResult?.model.workspaces[0]?.treeItems).toBe(firstTreeItems)
  })

  async function renderHarness(
    workspace: WorkspaceState,
    options: {
      isCollapsed?: boolean
      activeWorkspaceHasUnsavedChanges?: boolean
    } = {}
  ): Promise<void> {
    if (!container) {
      container = document.createElement('div')
      document.body.append(container)
      root = createRoot(container)
    }
    await act(async () => {
      root?.render(<Harness workspace={workspace} {...options} />)
    })
  }

  function Harness({
    workspace,
    isCollapsed = false,
    activeWorkspaceHasUnsavedChanges = true
  }: {
    workspace: WorkspaceState
    isCollapsed?: boolean
    activeWorkspaceHasUnsavedChanges?: boolean
  }): null {
    currentResult = useWorkspaceSidebarModel({
      hasLoadedWorkspaceSession: true,
      workspace,
      browsingWorkspace: null,
      activeFilePath: workspace.mainFilePath,
      recentEntries,
      workspaceFolderPaths,
      isCollapsed,
      locale: 'en',
      documentFileNavigationPolicy,
      activeRecentEntryKind: 'workspace',
      activeWorkspaceHasUnsavedChanges
    })
    return null
  }
})
