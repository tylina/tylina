import { useCallback, useEffect, useRef } from 'react'
import type { MutableRefObject } from 'react'

import type { EditorState } from '../editor/state'
import type {
  PersistedRecentEntry,
  PersistedWorkspaceRecord,
  WorkspacePersistenceApi
} from '../../../shared/workspace-persistence'
import {
  createPersistedWorkspaceRecord,
  createPersistedWorkspaceSessionFromBrowsingWorkspaceRecord,
  createPersistedWorkspaceSessionFromEditorState,
  createWorkspaceSessionSaveRequest,
  filterPersistedRecentEntriesByRemovedIds
} from './persistence-model'

export function useInitializeWorkspaceDiskBaseline({
  api,
  enabled,
  currentRecentEntry,
  currentWorkspace,
  diskWorkspaceRef,
  browsingWorkspaceRef,
  editorStateRef,
  workspaceFolderPathsRef,
  acceptDiskSnapshot
}: {
  api: WorkspacePersistenceApi | undefined
  enabled: boolean
  currentRecentEntry: PersistedRecentEntry | null
  currentWorkspace: PersistedWorkspaceRecord
  diskWorkspaceRef: MutableRefObject<PersistedWorkspaceRecord | null>
  browsingWorkspaceRef: MutableRefObject<PersistedWorkspaceRecord | null>
  editorStateRef: MutableRefObject<EditorState>
  workspaceFolderPathsRef: MutableRefObject<string[]>
  acceptDiskSnapshot(
    current: PersistedWorkspaceRecord,
    nextDisk: PersistedWorkspaceRecord
  ): string[]
}): void {
  useEffect(() => {
    if (
      !api ||
      !enabled ||
      !currentRecentEntry ||
      currentRecentEntry.kind === 'untitled' ||
      !currentWorkspace.mainFilePath ||
      diskWorkspaceRef.current?.rootPath === currentWorkspace.rootPath
    ) {
      return
    }

    const rootPath = currentWorkspace.rootPath
    let cancelled = false
    void api.refreshWorkspaceFolder({
      rootPath,
      currentMainFilePath: currentWorkspace.mainFilePath,
      scope: currentRecentEntry.kind === 'file' ? 'file' : 'workspace',
      loadedFilePaths: Object.keys(currentWorkspace.files)
    }).then((nextDisk) => {
      if (cancelled || !nextDisk) return
      const latestBrowsingWorkspace = browsingWorkspaceRef.current
      const latestState = editorStateRef.current
      const latestRecord = latestBrowsingWorkspace?.rootPath === rootPath
        ? latestBrowsingWorkspace
        : latestState.workspace.rootPath === rootPath
          ? createPersistedWorkspaceRecord({
              workspace: latestState.workspace,
              activeSourceFilePath: latestState.activeSourceFilePath,
              documentFileNavigationPolicy: latestState.documentFileNavigationPolicy,
              folders: workspaceFolderPathsRef.current
            })
          : null
      if (latestRecord) acceptDiskSnapshot(latestRecord, nextDisk)
    }).catch((error) => console.error('Read initial workspace disk snapshot failed', error))
    return () => {
      cancelled = true
    }
  }, [
    api,
    enabled,
    currentRecentEntry?.kind,
    currentWorkspace.rootPath,
    currentWorkspace.mainFilePath,
    diskWorkspaceRef,
    browsingWorkspaceRef,
    editorStateRef,
    workspaceFolderPathsRef,
    acceptDiskSnapshot
  ])
}

export function usePersistWorkspaceSession({
  api,
  enabled,
  editorStateRef,
  browsingWorkspaceRef,
  workspaceRecentEntriesRef,
  workspaceFolderPathsRef,
  removedRecentEntryIdsRef,
  sidebarCollapsed,
  changeToken
}: {
  api: WorkspacePersistenceApi | undefined
  enabled: boolean
  editorStateRef: MutableRefObject<EditorState>
  browsingWorkspaceRef: MutableRefObject<PersistedWorkspaceRecord | null>
  workspaceRecentEntriesRef: MutableRefObject<PersistedRecentEntry[]>
  workspaceFolderPathsRef: MutableRefObject<string[]>
  removedRecentEntryIdsRef: MutableRefObject<Set<string>>
  sidebarCollapsed: boolean
  changeToken: unknown
}): () => Promise<void> {
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve())
  const persistNow = useCallback((): Promise<void> => {
    if (!api || !enabled) return Promise.resolve()
    const browsingWorkspace = browsingWorkspaceRef.current
    const session = browsingWorkspace?.mainFilePath === null
      ? createPersistedWorkspaceSessionFromBrowsingWorkspaceRecord({
          record: browsingWorkspace,
          sidebarCollapsed,
          mode: editorStateRef.current.mode === 'split' ? 'split' : 'document',
          recentEntries: workspaceRecentEntriesRef.current
        })
      : createPersistedWorkspaceSessionFromEditorState({
          state: editorStateRef.current,
          sidebarCollapsed,
          recentEntries: workspaceRecentEntriesRef.current,
          folders: workspaceFolderPathsRef.current
        })
    const filteredSession = {
      ...session,
      recentEntries: filterPersistedRecentEntriesByRemovedIds(
        session.recentEntries,
        removedRecentEntryIdsRef.current
      )
    }
    const request = createWorkspaceSessionSaveRequest(filteredSession)
    const pending = saveQueueRef.current
      .catch(() => undefined)
      .then(() => api.saveSession(request))
    saveQueueRef.current = pending
    return pending
  }, [
    api,
    enabled,
    sidebarCollapsed,
    editorStateRef,
    browsingWorkspaceRef,
    workspaceRecentEntriesRef,
    workspaceFolderPathsRef,
    removedRecentEntryIdsRef
  ])

  useEffect(() => {
    if (!api || !enabled) return
    const saveTimeoutId = window.setTimeout(() => {
      void persistNow().catch((error) =>
        console.error('Workspace session save failed', error)
      )
    }, 250)
    return () => window.clearTimeout(saveTimeoutId)
  }, [persistNow, changeToken])
  useEffect(() => {
    const flush = (): void => {
      void persistNow().catch((error) =>
        console.error('Workspace session final save failed', error)
      )
    }
    window.addEventListener('beforeunload', flush)
    return () => window.removeEventListener('beforeunload', flush)
  }, [persistNow])
  return persistNow
}
