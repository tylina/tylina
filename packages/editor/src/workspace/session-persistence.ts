import { materializedWorkspaceFilePaths } from '@tylina/editor-host/workspace-materialized-files'
import { useCallback, useEffect } from 'react'
import type { MutableRefObject } from 'react'

import type { EditorState } from '../editor/state'
import type {
  PersistedRecentEntry,
  PersistedWorkspaceRecord,
  WorkspaceFolderRefreshResult,
  WorkspacePersistenceApi,
  WorkspaceSessionSaveResult
} from '@tylina/editor-host/workspace-persistence'
import {
  createPersistedWorkspaceRecord,
  createPersistedWorkspaceSessionFromBrowsingWorkspaceRecord,
  createPersistedWorkspaceSessionFromEditorState,
  createWorkspaceSessionSaveRequest,
  filterPersistedRecentEntriesByRemovedIds
} from './persistence-model'
import { isPersistedDraftWorkspaceRootPath } from '@tylina/editor-host/virtual-workspace-path'
import type { WorkspaceWriteQueue } from './workspace-write-queue'

export function useInitializeWorkspaceDiskBaseline({
  api,
  enabled,
  currentRecentEntry,
  currentWorkspace,
  diskWorkspaceRef,
  browsingWorkspaceRef,
  editorStateRef,
  workspaceFolderPathsRef,
  waitForPendingWrites,
  acceptDiskSnapshot,
  persistDraftWorkspace,
  onMainFileMissing
}: {
  api: WorkspacePersistenceApi | undefined
  enabled: boolean
  currentRecentEntry: PersistedRecentEntry | null
  currentWorkspace: PersistedWorkspaceRecord
  diskWorkspaceRef: MutableRefObject<PersistedWorkspaceRecord | null>
  browsingWorkspaceRef: MutableRefObject<PersistedWorkspaceRecord | null>
  editorStateRef: MutableRefObject<EditorState>
  workspaceFolderPathsRef: MutableRefObject<string[]>
  waitForPendingWrites(): Promise<void>
  acceptDiskSnapshot(
    current: PersistedWorkspaceRecord,
    nextDisk: PersistedWorkspaceRecord
  ): string[]
  persistDraftWorkspace(): Promise<unknown>
  onMainFileMissing(change: { rootPath: string; mainFilePath: string }): void
}): void {
  useEffect(() => {
    if (
      !api ||
      !enabled ||
      !currentRecentEntry ||
      (
        currentRecentEntry.kind === 'untitled' &&
        !isPersistedDraftWorkspaceRootPath(currentWorkspace.rootPath)
      ) ||
      diskWorkspaceRef.current?.rootPath === currentWorkspace.rootPath
    ) {
      return
    }

    const rootPath = currentWorkspace.rootPath
    const isPersistedDraft = currentRecentEntry.kind === 'untitled'
    const refreshDiskSnapshot = (): Promise<WorkspaceFolderRefreshResult> =>
      api.refreshWorkspaceFolder({
        rootPath,
        currentMainFilePath: currentWorkspace.mainFilePath,
        scope: currentRecentEntry.kind === 'file' ? 'file' : 'workspace',
        loadedFilePaths: materializedWorkspaceFilePaths(currentWorkspace),
        filePaths: currentWorkspace.filePaths,
        resourcePaths: Object.keys(currentWorkspace.resources)
      })
    let cancelled = false
    void (async () => {
      let attemptedDraftPersistence = false
      while (!cancelled) {
        await waitForPendingWrites()
        if (cancelled) return
        const diskAtRead = diskWorkspaceRef.current
        const refreshResult = await refreshDiskSnapshot()
        await waitForPendingWrites()
        if (cancelled) return
        if (diskWorkspaceRef.current !== diskAtRead) continue
        if (
          refreshResult.status === 'main-missing' &&
          isPersistedDraft &&
          !attemptedDraftPersistence
        ) {
          attemptedDraftPersistence = true
          await persistDraftWorkspace()
          continue
        }
        if (refreshResult.status === 'main-missing') {
          onMainFileMissing({
            rootPath,
            mainFilePath: refreshResult.mainFilePath
          })
          return
        }
        if (refreshResult.status !== 'available') return
        const nextDisk = refreshResult.workspace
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
        return
      }
    })().catch((error) => console.error('Read initial workspace disk snapshot failed', error))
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
    waitForPendingWrites,
    acceptDiskSnapshot,
    persistDraftWorkspace,
    onMainFileMissing
  ])
}

export function usePersistWorkspaceSession({
  api,
  enabled,
  editorStateRef,
  browsingWorkspaceRef,
  diskWorkspaceRef,
  writeQueue,
  canPersistDraftContents,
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
  diskWorkspaceRef: MutableRefObject<PersistedWorkspaceRecord | null>
  writeQueue: WorkspaceWriteQueue
  canPersistDraftContents(rootPath: string): boolean
  workspaceRecentEntriesRef: MutableRefObject<PersistedRecentEntry[]>
  workspaceFolderPathsRef: MutableRefObject<string[]>
  removedRecentEntryIdsRef: MutableRefObject<Set<string>>
  sidebarCollapsed: boolean
  changeToken: unknown
}): () => Promise<WorkspaceSessionSaveResult> {
  const persistNow = useCallback((): Promise<WorkspaceSessionSaveResult> => {
    if (!api || !enabled) {
      return Promise.resolve({ status: 'metadata-only' })
    }
    return writeQueue.run(async () => {
      // A delayed session save can wait behind an explicit source write. Read
      // the synchronous owners only once the operation reaches the queue so a
      // superseded Draft snapshot or selection can never be replayed.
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
      const request = createWorkspaceSessionSaveRequest(
        filteredSession,
        diskWorkspaceRef.current,
        {
          includeDraftContents: canPersistDraftContents(
            filteredSession.currentWorkspaceRootPath
          )
        }
      )
      const result = await api.saveSession(request)
      if (result.status !== 'saved') return result
      const activeRootPath =
        browsingWorkspaceRef.current?.rootPath ??
        editorStateRef.current.workspace.rootPath
      if (activeRootPath === result.workspace.rootPath) {
        diskWorkspaceRef.current = result.workspace
      }
      return result
    })
  }, [
    api,
    enabled,
    sidebarCollapsed,
    editorStateRef,
    browsingWorkspaceRef,
    diskWorkspaceRef,
    writeQueue,
    canPersistDraftContents,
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
