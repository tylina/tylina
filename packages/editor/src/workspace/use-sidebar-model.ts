import { useCallback, useMemo, useRef } from 'react'

import type { WorkspaceState } from '@tylina/document-intelligence'
import type {
  DocumentFileNavigationPolicy,
  PersistedRecentEntry,
  PersistedWorkspaceRecord
} from '@tylina/editor-host/workspace-persistence'
import {
  createWorkspaceSidebarModel,
  type WorkspaceSidebarModel
} from './ui-model'

export type ResolveWorkspaceFileSearchContent = (
  workspaceRootPath: string,
  filePath: string
) => string | undefined

export function useWorkspaceSidebarModel({
  hasLoadedWorkspaceSession,
  workspace,
  browsingWorkspace,
  activeFilePath,
  recentEntries,
  workspaceFolderPaths,
  isCollapsed,
  locale,
  documentFileNavigationPolicy,
  activeRecentEntryKind,
  activeWorkspaceHasUnsavedChanges
}: {
  hasLoadedWorkspaceSession: boolean
  workspace: WorkspaceState
  browsingWorkspace: PersistedWorkspaceRecord | null
  activeFilePath?: string
  recentEntries: PersistedRecentEntry[]
  workspaceFolderPaths: string[]
  isCollapsed: boolean
  locale: string
  documentFileNavigationPolicy: DocumentFileNavigationPolicy
  activeRecentEntryKind: PersistedRecentEntry['kind']
  activeWorkspaceHasUnsavedChanges: boolean
}): {
  model: WorkspaceSidebarModel
  resolveFileSearchContent: ResolveWorkspaceFileSearchContent
} {
  const contentSourcesRef = useRef({ workspace, browsingWorkspace })
  contentSourcesRef.current = { workspace, browsingWorkspace }

  const resolveFileSearchContent = useCallback<ResolveWorkspaceFileSearchContent>(
    (workspaceRootPath, filePath) => {
      const sources = contentSourcesRef.current
      if (sources.browsingWorkspace?.rootPath === workspaceRootPath) {
        return sources.browsingWorkspace.files[filePath]?.contents
      }
      if (sources.workspace.rootPath === workspaceRootPath) {
        return sources.workspace.files[filePath]?.contents
      }
      return undefined
    },
    []
  )

  const fileSetDependency =
    workspace.filePaths ?? Object.keys(workspace.files).sort().join('\0')
  const activeWorkspaceRootPath = hasLoadedWorkspaceSession
    ? browsingWorkspace?.rootPath ?? workspace.rootPath
    : undefined
  const structuralModel = useMemo(
    () =>
      createWorkspaceSidebarModel({
        workspaces: hasLoadedWorkspaceSession ? [workspace] : [],
        browsingWorkspace: hasLoadedWorkspaceSession ? browsingWorkspace : null,
        activeWorkspaceRootPath,
        activeRecentEntryKind: hasLoadedWorkspaceSession
          ? activeRecentEntryKind
          : undefined,
        activeFilePath: hasLoadedWorkspaceSession ? activeFilePath : undefined,
        recentEntries,
        workspaceFolderPaths,
        isCollapsed: false,
        locale,
        documentFileNavigationPolicy,
        activeWorkspaceHasUnsavedChanges: false
      }),
    [
      activeFilePath,
      activeRecentEntryKind,
      activeWorkspaceRootPath,
      browsingWorkspace,
      documentFileNavigationPolicy,
      fileSetDependency,
      hasLoadedWorkspaceSession,
      locale,
      recentEntries,
      workspace.mainFilePath,
      workspace.resources,
      workspace.rootPath,
      workspaceFolderPaths
    ]
  )
  const model = useMemo<WorkspaceSidebarModel>(
    () => ({
      ...structuralModel,
      isCollapsed,
      workspaces: structuralModel.workspaces.map((sidebarWorkspace) =>
        sidebarWorkspace.rootPath === activeWorkspaceRootPath
          ? {
              ...sidebarWorkspace,
              hasUnsavedChanges: activeWorkspaceHasUnsavedChanges
            }
          : sidebarWorkspace
      )
    }),
    [
      activeWorkspaceHasUnsavedChanges,
      activeWorkspaceRootPath,
      isCollapsed,
      structuralModel
    ]
  )

  return { model, resolveFileSearchContent }
}
