import { useEffect } from 'react'
import type { MutableRefObject } from 'react'

import type { EditorState } from '../editor/state'
import type {
  PersistedWorkspaceRecord,
  WorkspacePersistenceApi
} from '../../../shared/workspace-persistence'
import { createPersistedWorkspaceRecord } from './persistence-model'

export interface WorkspaceFolderDiskChange {
  rootPath: string
  changedPaths: readonly string[] | null
  current: PersistedWorkspaceRecord
  previousDisk: PersistedWorkspaceRecord
  nextDisk: PersistedWorkspaceRecord
}

export function useWorkspaceFolderChanges({
  api,
  browsingWorkspaceRef,
  editorStateRef,
  diskWorkspaceRef,
  refreshGenerationRef,
  scope,
  onChange,
  onMainFileMissing
}: {
  api: WorkspacePersistenceApi | undefined
  browsingWorkspaceRef: MutableRefObject<PersistedWorkspaceRecord | null>
  editorStateRef: MutableRefObject<EditorState>
  diskWorkspaceRef: MutableRefObject<PersistedWorkspaceRecord | null>
  refreshGenerationRef: MutableRefObject<number>
  scope: 'file' | 'workspace'
  onChange(change: WorkspaceFolderDiskChange): void
  onMainFileMissing(change: { rootPath: string; mainFilePath: string }): void
}): void {
  useEffect(() => {
    if (!api) return
    return api.onWorkspaceFolderChanged(({ rootPath, changedPaths }) => {
      const browsingWorkspace = browsingWorkspaceRef.current
      const state = editorStateRef.current
      const current = browsingWorkspace?.rootPath === rootPath
        ? browsingWorkspace
        : state.workspace.rootPath === rootPath
          ? createPersistedWorkspaceRecord({
              workspace: state.workspace,
              activeSourceFilePath: state.activeSourceFilePath,
              documentFileNavigationPolicy: state.documentFileNavigationPolicy
            })
          : null
      const previousDisk = diskWorkspaceRef.current
      if (!current || !previousDisk || previousDisk.rootPath !== rootPath) return

      const refreshGeneration = refreshGenerationRef.current + 1
      refreshGenerationRef.current = refreshGeneration
      void api.refreshWorkspaceFolder({
        rootPath,
        currentMainFilePath: current.mainFilePath,
        scope,
        loadedFilePaths: Object.keys(current.files)
      }).then((result) => {
        if (
          refreshGenerationRef.current !== refreshGeneration ||
          diskWorkspaceRef.current?.rootPath !== rootPath
        ) return
        if (result.status === 'main-missing') {
          onMainFileMissing({
            rootPath,
            mainFilePath: result.mainFilePath
          })
          return
        }
        if (result.status !== 'available') return
        const nextDisk = result.workspace

        const latestBrowsingWorkspace = browsingWorkspaceRef.current
        const latestState = editorStateRef.current
        const latestCurrent = latestBrowsingWorkspace?.rootPath === rootPath
          ? latestBrowsingWorkspace
          : latestState.workspace.rootPath === rootPath
            ? createPersistedWorkspaceRecord({
                workspace: latestState.workspace,
                activeSourceFilePath: latestState.activeSourceFilePath,
                documentFileNavigationPolicy: latestState.documentFileNavigationPolicy
              })
            : null
        const latestPreviousDisk = diskWorkspaceRef.current
        if (latestCurrent && latestPreviousDisk) {
          onChange({
            rootPath,
            changedPaths: changedPaths ?? null,
            current: latestCurrent,
            previousDisk: latestPreviousDisk,
            nextDisk
          })
        }
      }).catch((error) => console.error('Workspace folder refresh failed', error))
    })
  }, [
    api,
    browsingWorkspaceRef,
    editorStateRef,
    diskWorkspaceRef,
    refreshGenerationRef,
    scope,
    onChange,
    onMainFileMissing
  ])
}
