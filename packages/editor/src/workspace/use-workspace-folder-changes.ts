import { materializedWorkspaceFilePaths } from '@tylina/editor-host/workspace-materialized-files'
import { useEffect } from 'react'
import type { MutableRefObject } from 'react'

import type { EditorState } from '../editor/state'
import type {
  PersistedWorkspaceRecord,
  WorkspacePersistenceApi
} from '@tylina/editor-host/workspace-persistence'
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
  waitForPendingWrites,
  onChange,
  onMainFileMissing
}: {
  api: WorkspacePersistenceApi | undefined
  browsingWorkspaceRef: MutableRefObject<PersistedWorkspaceRecord | null>
  editorStateRef: MutableRefObject<EditorState>
  diskWorkspaceRef: MutableRefObject<PersistedWorkspaceRecord | null>
  refreshGenerationRef: MutableRefObject<number>
  scope: 'file' | 'workspace'
  waitForPendingWrites(): Promise<void>
  onChange(change: WorkspaceFolderDiskChange): void
  onMainFileMissing(change: { rootPath: string; mainFilePath: string }): void
}): void {
  useEffect(() => {
    if (!api) return
    let cancelled = false
    const unsubscribe = api.onWorkspaceFolderChanged(({ rootPath, changedPaths, mainFilePath }) => {
      const current = readCurrentWorkspace({
        rootPath,
        browsingWorkspaceRef,
        editorStateRef
      })
      if (!current || diskWorkspaceRef.current?.rootPath !== rootPath) return

      const refreshGeneration = refreshGenerationRef.current + 1
      refreshGenerationRef.current = refreshGeneration
      void (async () => {
        while (!cancelled && refreshGenerationRef.current === refreshGeneration) {
          await waitForPendingWrites()
          if (cancelled || refreshGenerationRef.current !== refreshGeneration) return

          const workspaceAtRead = readCurrentWorkspace({
            rootPath,
            browsingWorkspaceRef,
            editorStateRef
          })
          const diskAtRead = diskWorkspaceRef.current
          if (!workspaceAtRead || diskAtRead?.rootPath !== rootPath) return

          const result = await api.refreshWorkspaceFolder({
            rootPath,
            currentMainFilePath: mainFilePath === undefined ? workspaceAtRead.mainFilePath : mainFilePath,
            scope,
            loadedFilePaths: [...new Set([...materializedWorkspaceFilePaths(workspaceAtRead), ...materializedWorkspaceFilePaths(diskAtRead)])],
            filePaths: [...new Set([...workspaceAtRead.filePaths ?? [], ...diskAtRead.filePaths ?? []])],
            resourcePaths: [...new Set([...Object.keys(workspaceAtRead.resources), ...Object.keys(diskAtRead.resources)])]
          })
          await waitForPendingWrites()
          if (
            cancelled ||
            refreshGenerationRef.current !== refreshGeneration ||
            diskWorkspaceRef.current?.rootPath !== rootPath
          ) return

          // A local save or another accepted disk operation advanced the
          // baseline while this read was in flight. Its result may describe
          // the disk before that operation, so read again against the new
          // baseline instead of letting an older snapshot move time backwards.
          if (diskWorkspaceRef.current !== diskAtRead) continue

          if (result.status === 'main-missing') {
            // Undo/rename changes the canonical main before its debounced save.
            // Absence at that new path is not deletion of the accepted disk main.
            if (result.mainFilePath !== diskAtRead.mainFilePath) return
            onMainFileMissing({
              rootPath,
              mainFilePath: result.mainFilePath
            })
            return
          }
          if (result.status !== 'available') return
          const nextDisk = result.workspace

          const latestCurrent = readCurrentWorkspace({
            rootPath,
            browsingWorkspaceRef,
            editorStateRef
          })
          if (!latestCurrent) return
          onChange({
            rootPath,
            changedPaths: changedPaths ?? null,
            current: latestCurrent,
            previousDisk: diskAtRead,
            nextDisk
          })
          return
        }
      })().catch((error) => console.error('Workspace folder refresh failed', error))
    })
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [
    api,
    browsingWorkspaceRef,
    editorStateRef,
    diskWorkspaceRef,
    refreshGenerationRef,
    scope,
    waitForPendingWrites,
    onChange,
    onMainFileMissing
  ])
}

function readCurrentWorkspace({
  rootPath,
  browsingWorkspaceRef,
  editorStateRef
}: {
  rootPath: string
  browsingWorkspaceRef: MutableRefObject<PersistedWorkspaceRecord | null>
  editorStateRef: MutableRefObject<EditorState>
}): PersistedWorkspaceRecord | null {
  const browsingWorkspace = browsingWorkspaceRef.current
  if (browsingWorkspace?.rootPath === rootPath) return browsingWorkspace

  const state = editorStateRef.current
  return state.workspace.rootPath === rootPath
    ? createPersistedWorkspaceRecord({
        workspace: state.workspace,
        activeSourceFilePath: state.activeSourceFilePath,
        documentFileNavigationPolicy: state.documentFileNavigationPolicy
      })
    : null
}
