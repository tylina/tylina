import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Dispatch, MutableRefObject, SetStateAction } from 'react'

import type { EditorState } from '../editor/state'
import {
  toggleDocumentFileFocus,
  toggleDocumentFileInvisible
} from '../editor/state'
import type {
  PersistedRecentEntry,
  PersistedWorkspaceOpenResult,
  PersistedWorkspaceRecord,
  WorkspaceCreateEntryRequest,
  WorkspaceDeleteEntryRequest,
  WorkspaceImportEntriesRequest,
  WorkspaceMoveEntryRequest,
  WorkspacePathActionRequest,
  WorkspacePersistenceApi,
  WorkspaceRenameEntryResult,
  WorkspaceRenameEntryRequest
} from '../../../shared/workspace-persistence'
import type { WorkspaceSidebarRecentEntry } from './ui-model'
import {
  applyPersistedWorkspaceOpenResultToState,
  createBrowsingWorkspaceRecordFromPersistedWorkspaceSession,
  createEditorStateFromPersistedWorkspaceSession,
  createPersistedWorkspaceRecord,
  createPersistedRecentEntryId,
  mergePersistedRecentEntries,
  reconcileWorkspaceFolderSnapshot,
  removeDeletedWorkspacePathFromRecord,
  removePersistedRecentEntry,
  replacePersistedRecentEntry,
  selectNextPersistedRecentEntryAfterRemoval
} from './persistence-model'
import {
  remapEditorWorkspacePaths,
  remapPersistedWorkspaceRecordPaths,
  remapWorkspacePath
} from './path-move'
import {
  createDraftWorkspaceOpenResult,
  createWorkspaceMainFileOpenResult,
  isBrowsingWorkspaceOpenResult
} from './open-result'
import {
  createNoMainBrowsingWorkspaceRecord,
  togglePersistedDocumentFileNavigationPolicy,
  updateRecentDocumentFileNavigationPolicy as createUpdatedRecentDocumentFileNavigationPolicy
} from './document-file-navigation'
import {
  isPersistedRecentEntryActive,
  resolveActiveRecentEntryKind
} from './current-entry'
import { useWorkspaceDurability } from './use-workspace-durability'
import {
  useInitializeWorkspaceDiskBaseline,
  usePersistWorkspaceSession
} from './session-persistence'
import {
  useWorkspaceFolderChanges,
  type WorkspaceFolderDiskChange
} from './use-workspace-folder-changes'
import { openWorkspaceSourceFile } from './workspace-source-file-opening'
import { applyWorkspaceFolderRefreshToEditorState } from './workspace-folder-refresh'
import { isPersistedDraftWorkspaceRootPath } from '../../../shared/virtual-workspace-path'
import { createDraftContentPersistenceGate, resolveDraftPersistenceRecord } from './draft-content-persistence'
import { createWorkspaceWriteQueue } from './workspace-write-queue'
import type { WorkspaceSessionController } from './workspace-session-controller'
export type { WorkspaceSessionController } from './workspace-session-controller'

export function useWorkspaceSession({
  workspacePersistence,
  editorState,
  editorStateRef,
  setEditorState,
  replaceEditorState,
  isWorkspaceSidebarCollapsed,
  onLoadSidebarCollapsed,
  hasDocumentIntelligence,
  applyExternalEditorRefresh,
  finishExternalEditTransition
}: {
  workspacePersistence: WorkspacePersistenceApi | undefined
  editorState: EditorState
  editorStateRef: MutableRefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  replaceEditorState(state: EditorState): void
  isWorkspaceSidebarCollapsed: boolean
  onLoadSidebarCollapsed(sidebarCollapsed: boolean): void
  hasDocumentIntelligence: boolean
  applyExternalEditorRefresh?: (
    currentState: EditorState,
    refreshedState: EditorState,
    changedPaths: readonly string[] | null
  ) => void
  finishExternalEditTransition?(): void
}): WorkspaceSessionController {
  const [workspaceWriteQueue] = useState(createWorkspaceWriteQueue)
  const [workspaceRecentEntries, setWorkspaceRecentEntries] = useState<
    PersistedRecentEntry[]
  >([])
  const [browsingWorkspaceRecord, setBrowsingWorkspaceRecord] =
    useState<PersistedWorkspaceRecord | null>(null)
  const [workspaceFolderPaths, setWorkspaceFolderPaths] = useState<string[]>([])
  const workspaceFolderPathsRef = useRef(workspaceFolderPaths)
  workspaceFolderPathsRef.current = workspaceFolderPaths
  const browsingWorkspaceRecordRef = useRef(browsingWorkspaceRecord)
  browsingWorkspaceRecordRef.current = browsingWorkspaceRecord
  const diskWorkspaceRecordRef = useRef<PersistedWorkspaceRecord | null>(null)
  const draftContentPersistenceGateRef = useRef(
    createDraftContentPersistenceGate()
  )
  const workspaceSourceFileOpenGenerationRef = useRef(0)
  const workspaceRefreshGenerationRef = useRef(0)
  const workspaceRecentEntriesRef = useRef(workspaceRecentEntries)
  workspaceRecentEntriesRef.current = workspaceRecentEntries
  const removedRecentEntryIdsRef = useRef<Set<string>>(new Set())
  const [hasLoadedWorkspaceSession, setHasLoadedWorkspaceSession] = useState(
    () => !workspacePersistence
  )
  const currentWorkspaceRecord = useMemo(
    () => browsingWorkspaceRecord ?? createPersistedWorkspaceRecord({
      workspace: editorState.workspace,
      activeSourceFilePath: editorState.activeSourceFilePath,
      documentFileNavigationPolicy: editorState.documentFileNavigationPolicy,
      folders: workspaceFolderPaths
    }),
    [
      browsingWorkspaceRecord,
      editorState.workspace,
      editorState.activeSourceFilePath,
      editorState.documentFileNavigationPolicy,
      workspaceFolderPaths
    ]
  )
  const activeRecentEntryKind = resolveActiveRecentEntryKind({
    rootPath: currentWorkspaceRecord.rootPath,
    documentInteractionScope: editorState.documentInteractionScope,
    isBrowsingWorkspace: browsingWorkspaceRecord !== null
  })
  const currentRecentEntry = useMemo(
    () => workspaceRecentEntries.find((entry) =>
      isPersistedRecentEntryActive(entry, {
        kind: activeRecentEntryKind,
        rootPath: currentWorkspaceRecord.rootPath,
        mainFilePath: currentWorkspaceRecord.mainFilePath
      })
    ) ?? null,
    [
      activeRecentEntryKind,
      currentWorkspaceRecord.rootPath,
      currentWorkspaceRecord.mainFilePath,
      workspaceRecentEntries
    ]
  )
  const sessionPersistenceChangeToken = useMemo(() => ({
    workspace: editorState.workspace,
    documentFileNavigationPolicy: editorState.documentFileNavigationPolicy,
    mode: editorState.mode,
    activeSourceFilePath: editorState.activeSourceFilePath,
    browsingWorkspaceRecord,
    workspaceRecentEntries,
    workspaceFolderPaths
  }), [
    editorState.workspace,
    editorState.documentFileNavigationPolicy,
    editorState.mode,
    editorState.activeSourceFilePath,
    browsingWorkspaceRecord,
    workspaceRecentEntries,
    workspaceFolderPaths
  ])
  const workspaceDurability = useWorkspaceDurability({
    api: workspacePersistence,
    enabled: hasLoadedWorkspaceSession,
    workspace: currentWorkspaceRecord,
    activeRecentEntryKind, recentEntry: currentRecentEntry,
    diskWorkspaceRef: diskWorkspaceRecordRef,
    writeQueue: workspaceWriteQueue,
    onSaveAsSuccess: handleSaveAsSuccess,
    onMainFileRestored: (rootPath) => {
      draftContentPersistenceGateRef.current.observeMainFileRestored(rootPath)
    }
  })
  const handleMainFileMissing = useCallback(({
    rootPath,
    mainFilePath
  }: {
    rootPath: string
    mainFilePath: string
  }): void => {
    draftContentPersistenceGateRef.current.observeMainFileMissing(rootPath)
    workspaceDurability.markMainFileMissing(mainFilePath)
  }, [workspaceDurability.markMainFileMissing])
  const canPersistDraftContents = useCallback((rootPath: string): boolean => {
    const current = resolveDraftPersistenceRecord({
      rootPath,
      browsingWorkspace: browsingWorkspaceRecordRef.current,
      state: editorStateRef.current,
      folders: workspaceFolderPathsRef.current
    })
    const disk = diskWorkspaceRecordRef.current
    return draftContentPersistenceGateRef.current.canPersist({
      rootPath,
      current,
      disk
    })
  }, [editorStateRef])
  const persistWorkspaceSessionNow = usePersistWorkspaceSession({
    api: workspacePersistence,
    enabled: hasLoadedWorkspaceSession,
    editorStateRef,
    browsingWorkspaceRef: browsingWorkspaceRecordRef,
    diskWorkspaceRef: diskWorkspaceRecordRef,
    writeQueue: workspaceWriteQueue,
    canPersistDraftContents,
    workspaceRecentEntriesRef,
    workspaceFolderPathsRef,
    removedRecentEntryIdsRef,
    sidebarCollapsed: isWorkspaceSidebarCollapsed,
    changeToken: sessionPersistenceChangeToken
  })
  useInitializeWorkspaceDiskBaseline({
    api: workspacePersistence,
    enabled: hasLoadedWorkspaceSession,
    currentRecentEntry,
    currentWorkspace: currentWorkspaceRecord,
    diskWorkspaceRef: diskWorkspaceRecordRef,
    browsingWorkspaceRef: browsingWorkspaceRecordRef,
    editorStateRef,
    workspaceFolderPathsRef,
    waitForPendingWrites: workspaceWriteQueue.waitForIdle,
    acceptDiskSnapshot: workspaceDurability.acceptDiskSnapshot,
    persistDraftWorkspace: persistWorkspaceSessionNow,
    onMainFileMissing: handleMainFileMissing
  })
  const applyWorkspaceFolderDiskChange = useCallback(({
    rootPath,
    changedPaths,
    current,
    previousDisk,
    nextDisk
  }: WorkspaceFolderDiskChange): void => {
    const refreshedRecord = reconcileWorkspaceFolderSnapshot({
      current,
      previousDisk,
      nextDisk
    })
    const conflicts = workspaceDurability.acceptDiskSnapshot(current, nextDisk)
    draftContentPersistenceGateRef.current.observeDiskRefresh({
      rootPath,
      conflicts,
      current: refreshedRecord,
      disk: nextDisk
    })
    setWorkspaceFolderPaths(nextDisk.folders ?? [])
    if (browsingWorkspaceRecordRef.current?.rootPath === rootPath) {
      setBrowsingWorkspaceRecord(refreshedRecord)
      return
    }
    const currentState = editorStateRef.current
    const refreshedState = applyWorkspaceFolderRefreshToEditorState(
      currentState,
      refreshedRecord,
      { changedPaths }
    )
    if (refreshedState !== currentState) {
      if (applyExternalEditorRefresh) {
        applyExternalEditorRefresh(currentState, refreshedState, changedPaths)
      } else {
        replaceEditorState(refreshedState)
      }
    }
  }, [
    editorStateRef,
    replaceEditorState,
    applyExternalEditorRefresh,
    workspaceDurability.acceptDiskSnapshot
  ])
  useWorkspaceFolderChanges({
    api: workspacePersistence,
    browsingWorkspaceRef: browsingWorkspaceRecordRef,
    editorStateRef,
    diskWorkspaceRef: diskWorkspaceRecordRef,
    refreshGenerationRef: workspaceRefreshGenerationRef,
    scope: currentRecentEntry?.kind === 'file' ? 'file' : 'workspace',
    waitForPendingWrites: workspaceWriteQueue.waitForIdle,
    onChange: applyWorkspaceFolderDiskChange,
    onMainFileMissing: handleMainFileMissing
  })

  useEffect(() => {
    if (!workspacePersistence) {
      setHasLoadedWorkspaceSession(true)
      return
    }

    let cancelled = false
    void workspacePersistence
      .loadSession()
      .then((session) => {
        if (cancelled) {
          return
        }

        if (session) {
          const browsingWorkspace =
            createBrowsingWorkspaceRecordFromPersistedWorkspaceSession(session)
          const restoredWorkspace =
            session.workspaces.find(
              (workspace) => workspace.rootPath === session.currentWorkspaceRootPath
            ) ?? session.workspaces[0] ?? null
          diskWorkspaceRecordRef.current = null
          setWorkspaceFolderPaths(restoredWorkspace?.folders ?? [])
          setWorkspaceRecentEntries(session.recentEntries)
          if (browsingWorkspace) {
            setBrowsingWorkspaceRecord(browsingWorkspace)
          } else {
            setBrowsingWorkspaceRecord(null)
            replaceEditorState(
              createEditorStateFromPersistedWorkspaceSession(session, {
                hasDocumentIntelligence
              })
            )
          }
          onLoadSidebarCollapsed(session.sidebarCollapsed)
        } else {
          applyPersistedWorkspaceOpenResult(
            createDraftWorkspaceOpenResult({
              source: '',
              now: Date.now()
            })
          )
        }
        setHasLoadedWorkspaceSession(true)
      })
      .catch((error) => {
        if (!cancelled) {
          console.error('Workspace session load failed', error)
          setHasLoadedWorkspaceSession(true)
        }
      })

    return () => {
      cancelled = true
    }
  }, [workspacePersistence, hasDocumentIntelligence])

  useEffect(() => {
    if (!workspacePersistence || !hasLoadedWorkspaceSession) {
      return
    }

    const currentRootPath =
      browsingWorkspaceRecord?.rootPath ?? editorState.workspace.rootPath
    const shouldWatchFilesystemEntry =
      currentRecentEntry?.kind === 'workspace' ||
      currentRecentEntry?.kind === 'file' ||
      (
        currentRecentEntry?.kind === 'untitled' &&
        isPersistedDraftWorkspaceRootPath(currentRootPath)
      )
    void workspacePersistence
      .setWorkspaceFolderWatch(shouldWatchFilesystemEntry ? currentRootPath : null)
      .catch((error) => console.error('Workspace folder watch failed', error))

    return () => {
      void workspacePersistence.setWorkspaceFolderWatch(null)
    }
  }, [
    workspacePersistence,
    hasLoadedWorkspaceSession,
    browsingWorkspaceRecord?.rootPath,
    editorState.workspace.rootPath,
    currentRecentEntry?.kind
  ])

  function handleRequestOpenItem(
    kind: 'file' | 'workspace' = 'file'
  ): Promise<'file' | 'workspace' | null> {
    if (!workspacePersistence) {
      return Promise.resolve(null)
    }

    return workspaceDurability.prepareWorkspaceSwitch(persistWorkspaceSessionNow)
      .then((ready) => {
        if (!ready) return null
        return kind === 'workspace'
          ? workspacePersistence.openWorkspaceFolder()
          : workspacePersistence.openTypstFile()
      })
      .then((result) => {
        if (result) {
          applyPersistedWorkspaceOpenResult(result)
          return result.recentEntry.kind === 'workspace' ? 'workspace' : 'file'
        }
        return null
      })
      .catch((error) => {
        console.error(
          kind === 'workspace'
            ? 'Open workspace folder failed'
            : 'Open Typst file failed',
          error
        )
        return null
      })
  }

  const prepareApplicationClose = useCallback((): Promise<boolean> =>
    workspaceDurability.prepareApplicationClose(persistWorkspaceSessionNow), [
    persistWorkspaceSessionNow,
    workspaceDurability.prepareApplicationClose
  ])

  const handleOpenTypstPath = useCallback((path: string): void => {
    if (!workspacePersistence) return
    void workspaceDurability.prepareWorkspaceSwitch(persistWorkspaceSessionNow)
      .then((ready) => ready ? workspacePersistence.openTypstPath(path) : null)
      .then((result) => {
        if (result) applyPersistedWorkspaceOpenResult(result)
      })
      .catch((error) => console.error('Open Typst file from system failed', error))
  }, [
    persistWorkspaceSessionNow,
    workspaceDurability.prepareWorkspaceSwitch,
    workspacePersistence
  ])

  function handleCreateDraftWorkspace(): void {
    void workspaceDurability.prepareWorkspaceSwitch(persistWorkspaceSessionNow).then((ready) => {
      if (!ready) return
      applyPersistedWorkspaceOpenResult(
        createDraftWorkspaceOpenResult({
          source: '',
          now: Date.now()
        })
      )
    })
  }

  function handleSaveAsSuccess(
    result: PersistedWorkspaceOpenResult,
    previousEntry: PersistedRecentEntry | null
  ): void {
    if (previousEntry?.kind === 'untitled') {
      const nextRecentEntries = removePersistedRecentEntry(
        workspaceRecentEntriesRef.current,
        previousEntry
      )
      workspaceRecentEntriesRef.current = nextRecentEntries
      setWorkspaceRecentEntries(nextRecentEntries)
      if (workspacePersistence) {
        void workspacePersistence.deleteRecentEntry(previousEntry).catch((error) =>
          console.error('Delete saved Draft data failed', error)
        )
      }
    }
    applyPersistedWorkspaceOpenResult(result)
  }

  function handleOpenRecentEntry(entry: PersistedRecentEntry): void {
    if (!workspacePersistence) {
      return
    }

    void workspaceDurability.prepareWorkspaceSwitch(persistWorkspaceSessionNow)
      .then((ready) => ready ? workspacePersistence.openRecentEntry(entry) : null)
      .then((result) => {
        if (result) {
          applyPersistedWorkspaceOpenResult(result)
        }
      })
      .catch((error) => console.error('Open recent workspace failed', error))
  }

  function handleDeleteRecentEntry(entry: WorkspaceSidebarRecentEntry): void {
    const removedEntryId = createPersistedRecentEntryId(entry)
    removedRecentEntryIdsRef.current.add(removedEntryId)
    const nextRecentEntries = removePersistedRecentEntry(
      workspaceRecentEntriesRef.current,
      entry
    )
    workspaceRecentEntriesRef.current = nextRecentEntries
    setWorkspaceRecentEntries(nextRecentEntries)

    if (workspacePersistence) {
      void workspacePersistence
        .deleteRecentEntry(entry)
        .catch((error) => console.error('Delete recent workspace failed', error))
    }

    if (entry.isActive) {
      openNextRecentEntryOrEmptyDraft(
        selectNextPersistedRecentEntryAfterRemoval(workspaceRecentEntriesRef.current, entry)
      )
    }
  }

  function handleRenameRecentEntry(entry: WorkspaceSidebarRecentEntry, name: string): void {
    if (!workspacePersistence) {
      return
    }

    void workspacePersistence
      .renameRecentEntry({ entry, name })
      .then((result) => {
        if (!result) {
          return
        }

        const nextRecentEntries = replacePersistedRecentEntry(
          workspaceRecentEntriesRef.current,
          entry,
          result.entry
        )
        workspaceRecentEntriesRef.current = nextRecentEntries
        setWorkspaceRecentEntries(nextRecentEntries)

        if (!entry.isActive || !result.pathMove) {
          return
        }

        const currentBrowsingWorkspace = browsingWorkspaceRecordRef.current
        if (
          entry.kind === 'workspace' &&
          currentBrowsingWorkspace?.rootPath === entry.rootPath
        ) {
          setBrowsingWorkspaceRecord(
            remapPersistedWorkspaceRecordPaths(currentBrowsingWorkspace, result.pathMove)
          )
        } else if (isActiveRecentEntryForEditorState(entry, editorStateRef.current)) {
          replaceEditorState(remapEditorWorkspacePaths(editorStateRef.current, result.pathMove!))
        }

        const previousDisk = diskWorkspaceRecordRef.current
        if (previousDisk?.rootPath === entry.rootPath) {
          diskWorkspaceRecordRef.current = remapPersistedWorkspaceRecordPaths(
            previousDisk,
            result.pathMove
          )
          setWorkspaceFolderPaths((paths) =>
            paths.map((path) => remapWorkspacePath(path, result.pathMove!))
          )
        }
      })
      .catch((error) => console.error('Rename recent workspace failed', error))
  }

  function openNextRecentEntryOrEmptyDraft(nextEntry: PersistedRecentEntry | null): void {
    if (!nextEntry || !workspacePersistence) {
      openEmptyDraftWorkspace()
      return
    }

    void workspacePersistence
      .openRecentEntry(nextEntry)
      .then((result) => {
        if (result) {
          applyPersistedWorkspaceOpenResult(result)
          return
        }

        openEmptyDraftWorkspace()
      })
      .catch((error) => {
        console.error('Open next recent workspace failed', error)
        openEmptyDraftWorkspace()
      })
  }

  function openEmptyDraftWorkspace(): void {
    applyPersistedWorkspaceOpenResult(
      createDraftWorkspaceOpenResult({
        source: '',
        now: Date.now()
      })
    )
  }

  function applyPersistedWorkspaceOpenResult(result: PersistedWorkspaceOpenResult): void {
    workspaceDurability.acceptOpenedWorkspace(result)
    setWorkspaceFolderPaths(
      result.recentEntry.kind === 'workspace' ? result.workspace.folders ?? [] : []
    )
    removedRecentEntryIdsRef.current.delete(createPersistedRecentEntryId(result.recentEntry))
    if (isBrowsingWorkspaceOpenResult(result)) {
      const nextRecentEntries = mergePersistedRecentEntries([
        result.recentEntry,
        ...workspaceRecentEntriesRef.current
      ])
      workspaceRecentEntriesRef.current = nextRecentEntries
      setWorkspaceRecentEntries(nextRecentEntries)
      setBrowsingWorkspaceRecord(result.workspace)
      return
    }

    setBrowsingWorkspaceRecord(null)
    const applied = applyPersistedWorkspaceOpenResultToState({
      result,
      currentState: editorStateRef.current,
      recentEntries: workspaceRecentEntriesRef.current,
      sidebarCollapsed: isWorkspaceSidebarCollapsed,
      hasDocumentIntelligence
    })

    setWorkspaceRecentEntries(applied.recentEntries)
    replaceEditorState(applied.state)
  }

  function handleSwitchWorkspaceMainFile(filePath: string): Promise<boolean> {
    finishExternalEditTransition?.()
    return openWorkspaceSourceFile({
      filePath,
      editorFileTarget: 'main',
      workspacePersistence,
      browsingWorkspaceRef: browsingWorkspaceRecordRef,
      setBrowsingWorkspace: setBrowsingWorkspaceRecord,
      editorStateRef,
      setEditorState,
      replaceEditorState,
      diskWorkspaceRef: diskWorkspaceRecordRef,
      requestGenerationRef: workspaceSourceFileOpenGenerationRef,
      onBrowsingWorkspaceFileOpened: (workspace) => {
        applyPersistedWorkspaceOpenResult(
          createWorkspaceMainFileOpenResult({ workspace, filePath, now: Date.now() })
        )
      }
    })
  }

  function handleToggleWorkspaceMainFile(filePath: string): void {
    const browsingWorkspace = browsingWorkspaceRecordRef.current
    if (browsingWorkspace) {
      void handleSwitchWorkspaceMainFile(filePath)
      return
    }

    const currentState = editorStateRef.current
    if (currentState.workspace.mainFilePath !== filePath) {
      void handleSwitchWorkspaceMainFile(filePath)
      return
    }

    const nextBrowsingWorkspace = createNoMainBrowsingWorkspaceRecord({
      state: currentState,
      folders: workspaceFolderPathsRef.current
    })
    browsingWorkspaceRecordRef.current = nextBrowsingWorkspace
    setBrowsingWorkspaceRecord(nextBrowsingWorkspace)

    const currentRecentEntry = workspaceRecentEntriesRef.current.find(
      (entry) => entry.kind === 'workspace' && entry.rootPath === nextBrowsingWorkspace.rootPath
    )
    if (currentRecentEntry) {
      const nextRecentEntries = replacePersistedRecentEntry(
        workspaceRecentEntriesRef.current,
        currentRecentEntry,
        { ...currentRecentEntry, mainFilePath: null, updatedAt: Date.now() }
      )
      workspaceRecentEntriesRef.current = nextRecentEntries
      setWorkspaceRecentEntries(nextRecentEntries)
    }
  }

  function handleOpenWorkspaceSourceFile(filePath: string): void {
    void openWorkspaceSourceFile({
      filePath,
      workspacePersistence,
      browsingWorkspaceRef: browsingWorkspaceRecordRef,
      setBrowsingWorkspace: setBrowsingWorkspaceRecord,
      editorStateRef,
      setEditorState,
      replaceEditorState,
      diskWorkspaceRef: diskWorkspaceRecordRef,
      requestGenerationRef: workspaceSourceFileOpenGenerationRef
    })
  }

  function handleToggleDocumentFileInvisible(filePath: string): void {
    const browsingWorkspace = browsingWorkspaceRecordRef.current
    const browsingPolicy = browsingWorkspace
      ? togglePersistedDocumentFileNavigationPolicy({
          workspace: browsingWorkspace,
          filePath,
          kind: 'invisible'
        })
      : null
    if (browsingPolicy) {
      updateBrowsingDocumentFileNavigationPolicy(browsingPolicy)
      return
    }

    const currentState = editorStateRef.current
    const nextState = toggleDocumentFileInvisible(currentState, filePath)
    if (nextState === currentState) return
    editorStateRef.current = nextState
    setEditorState(nextState)
    updateRecentDocumentFileNavigationPolicy(
      nextState.workspace.rootPath,
      nextState.documentFileNavigationPolicy
    )
  }

  function handleToggleDocumentFileFocus(filePath: string): void {
    const browsingWorkspace = browsingWorkspaceRecordRef.current
    const browsingPolicy = browsingWorkspace
      ? togglePersistedDocumentFileNavigationPolicy({
          workspace: browsingWorkspace,
          filePath,
          kind: 'focus'
        })
      : null
    if (browsingPolicy) {
      updateBrowsingDocumentFileNavigationPolicy(browsingPolicy)
      return
    }

    const currentState = editorStateRef.current
    const nextState = toggleDocumentFileFocus(currentState, filePath)
    if (nextState === currentState) return
    editorStateRef.current = nextState
    setEditorState(nextState)
    updateRecentDocumentFileNavigationPolicy(
      nextState.workspace.rootPath,
      nextState.documentFileNavigationPolicy
    )
  }

  function updateBrowsingDocumentFileNavigationPolicy(
    documentFileNavigationPolicy: NonNullable<
      PersistedWorkspaceRecord['documentFileNavigationPolicy']
    >
  ): void {
    const currentWorkspace = browsingWorkspaceRecordRef.current
    if (!currentWorkspace) return
    const nextWorkspace = { ...currentWorkspace, documentFileNavigationPolicy }
    browsingWorkspaceRecordRef.current = nextWorkspace
    setBrowsingWorkspaceRecord(nextWorkspace)
    updateRecentDocumentFileNavigationPolicy(
      nextWorkspace.rootPath,
      documentFileNavigationPolicy
    )
  }

  function updateRecentDocumentFileNavigationPolicy(
    rootPath: string,
    documentFileNavigationPolicy: NonNullable<
      PersistedWorkspaceRecord['documentFileNavigationPolicy']
    >
  ): void {
    const nextRecentEntries = createUpdatedRecentDocumentFileNavigationPolicy({
      entries: workspaceRecentEntriesRef.current,
      rootPath,
      policy: documentFileNavigationPolicy,
      updatedAt: Date.now()
    })
    if (nextRecentEntries === workspaceRecentEntriesRef.current) return
    workspaceRecentEntriesRef.current = nextRecentEntries
    setWorkspaceRecentEntries(nextRecentEntries)
  }

  function handleCreateWorkspaceEntry(request: WorkspaceCreateEntryRequest): void {
    if (!workspacePersistence) {
      return
    }

    void workspacePersistence
      .createWorkspaceEntry(request)
      .then((record) => applyWorkspaceMutationRecord(record))
      .catch((error) => console.error('Create workspace entry failed', error))
  }

  function handleRenameWorkspaceEntry(request: WorkspaceRenameEntryRequest): void {
    if (!workspacePersistence) {
      return
    }

    void workspacePersistence
      .renameWorkspaceEntry(request)
      .then(applyWorkspaceRenameMutationResult)
      .catch((error) => console.error('Rename workspace entry failed', error))
  }

  function handleMoveWorkspaceEntry(request: WorkspaceMoveEntryRequest): void {
    if (!workspacePersistence) {
      return
    }

    void workspacePersistence
      .moveWorkspaceEntry(request)
      .then(applyWorkspaceRenameMutationResult)
      .catch((error) => console.error('Move workspace entry failed', error))
  }

  function handleImportWorkspaceEntries(request: WorkspaceImportEntriesRequest): void {
    if (!workspacePersistence) {
      return
    }

    void workspacePersistence
      .importWorkspaceEntries(request)
      .then((record) => applyWorkspaceMutationRecord(record))
      .catch((error) => console.error('Import workspace entries failed', error))
  }

  function handleDeleteWorkspaceEntry(request: WorkspaceDeleteEntryRequest): void {
    if (!workspacePersistence) {
      return
    }

    void workspacePersistence
      .deleteWorkspaceEntry(request)
      .then((record) => applyWorkspaceMutationRecord(record, request.path))
      .catch((error) => console.error('Delete workspace entry failed', error))
  }

  function handleRevealWorkspacePath(request: WorkspacePathActionRequest): void {
    if (!workspacePersistence) {
      return
    }

    void workspacePersistence
      .revealWorkspacePath(request)
      .catch((error) => console.error('Reveal workspace path failed', error))
  }

  function handleShowWorkspacePathInfo(request: WorkspacePathActionRequest): void {
    if (!workspacePersistence) {
      return
    }

    void workspacePersistence
      .showWorkspacePathInfo(request)
      .catch((error) => console.error('Show workspace path info failed', error))
  }

  function handleOpenWorkspacePath(request: WorkspacePathActionRequest): void {
    if (!workspacePersistence) {
      return
    }

    void workspacePersistence
      .openWorkspacePath(request)
      .catch((error) => console.error('Open workspace path failed', error))
  }

  function handleCopyWorkspacePath(request: WorkspacePathActionRequest): void {
    if (!workspacePersistence) {
      return
    }

    void workspacePersistence
      .copyWorkspacePath(request)
      .catch((error) => console.error('Copy workspace path failed', error))
  }

  function handleCopyWorkspaceText(text: string): void {
    if (!workspacePersistence) {
      return
    }

    void workspacePersistence
      .copyWorkspaceText(text)
      .catch((error) => console.error('Copy workspace text failed', error))
  }

  function applyWorkspaceMutationRecord(
    record: PersistedWorkspaceRecord | null,
    deletedPath?: string
  ): void {
    if (!record) {
      return
    }

    const currentBrowsingWorkspace = browsingWorkspaceRecordRef.current
    const currentState = editorStateRef.current
    const currentRecord =
      currentBrowsingWorkspace?.rootPath === record.rootPath
        ? currentBrowsingWorkspace
        : currentState.workspace.rootPath === record.rootPath
          ? createPersistedWorkspaceRecord({
              workspace: currentState.workspace,
              activeSourceFilePath: currentState.activeSourceFilePath,
              documentFileNavigationPolicy: currentState.documentFileNavigationPolicy,
              folders: workspaceFolderPathsRef.current
            })
          : null
    const previousDisk = diskWorkspaceRecordRef.current
    if (!currentRecord || previousDisk?.rootPath !== record.rootPath) {
      return
    }

    let reconciledRecord = reconcileWorkspaceFolderSnapshot({
      current: currentRecord,
      previousDisk,
      nextDisk: record
    })
    if (deletedPath) {
      reconciledRecord = removeDeletedWorkspacePathFromRecord({
        current: reconciledRecord,
        nextDisk: record,
        deletedPath
      })
    }

    workspaceRefreshGenerationRef.current += 1
    diskWorkspaceRecordRef.current = record
    setWorkspaceFolderPaths(record.folders ?? [])

    if (currentBrowsingWorkspace?.rootPath === record.rootPath || !reconciledRecord.mainFilePath) {
      setBrowsingWorkspaceRecord(reconciledRecord)
    } else {
      const refreshedState = applyWorkspaceFolderRefreshToEditorState(currentState, reconciledRecord)
      if (refreshedState !== currentState) {
        replaceEditorState(refreshedState)
      }
    }
    updateRecentEntryAfterWorkspaceMutation(record)
  }

  function applyWorkspaceRenameMutationResult(result: WorkspaceRenameEntryResult | null): void {
    if (!result) {
      return
    }

    const { workspace, pathMove } = result
    workspaceRefreshGenerationRef.current += 1
    const currentBrowsingWorkspace = browsingWorkspaceRecordRef.current
    if (currentBrowsingWorkspace?.rootPath === workspace.rootPath) {
      setBrowsingWorkspaceRecord(remapPersistedWorkspaceRecordPaths(currentBrowsingWorkspace, pathMove))
    } else if (editorStateRef.current.workspace.rootPath === workspace.rootPath) {
      replaceEditorState(remapEditorWorkspacePaths(editorStateRef.current, pathMove))
    }

    const previousDisk = diskWorkspaceRecordRef.current
    if (previousDisk?.rootPath === workspace.rootPath) {
      diskWorkspaceRecordRef.current = workspace
    }
    setWorkspaceFolderPaths(workspace.folders ?? [])

    updateRecentEntryAfterWorkspaceMutation(workspace)
  }

  function updateRecentEntryAfterWorkspaceMutation(
    workspace: PersistedWorkspaceRecord
  ): void {
    const currentRecentEntry = workspaceRecentEntriesRef.current.find(
      (entry) => entry.kind === 'workspace' && entry.rootPath === workspace.rootPath
    )
    if (!currentRecentEntry) {
      return
    }

    const nextRecentEntries = replacePersistedRecentEntry(
      workspaceRecentEntriesRef.current,
      currentRecentEntry,
      {
        ...currentRecentEntry,
        mainFilePath: workspace.mainFilePath,
        updatedAt: Date.now()
      }
    )
    workspaceRecentEntriesRef.current = nextRecentEntries
    setWorkspaceRecentEntries(nextRecentEntries)
  }

  return {
    workspaceRecentEntries,
    browsingWorkspaceRecord,
    activeRecentEntryKind,
    workspaceFolderPaths,
    hasLoadedWorkspaceSession,
    hasUnsavedChanges: workspaceDurability.hasUnsavedChanges,
    workspaceSaveIssue: workspaceDurability.issue,
    applyPersistedWorkspaceOpenResult,
    prepareApplicationClose,
    handleOpenTypstPath,
    handleRequestOpenItem,
    handleSaveWorkspace: workspaceDurability.save,
    handleSaveWorkspaceAs: workspaceDurability.saveAs,
    handleCreateDraftWorkspace,
    handleOpenRecentEntry,
    handleDeleteRecentEntry,
    handleRenameRecentEntry,
    handleSwitchWorkspaceMainFile,
    handleToggleWorkspaceMainFile,
    handleOpenWorkspaceSourceFile,
    handleToggleDocumentFileInvisible,
    handleToggleDocumentFileFocus,
    handleCreateWorkspaceEntry,
    handleRenameWorkspaceEntry,
    handleMoveWorkspaceEntry,
    handleImportWorkspaceEntries,
    handleDeleteWorkspaceEntry,
    handleRevealWorkspacePath,
    handleShowWorkspacePathInfo,
    handleOpenWorkspacePath,
    handleCopyWorkspacePath,
    handleCopyWorkspaceText
  }
}

function isActiveRecentEntryForEditorState(
  entry: WorkspaceSidebarRecentEntry,
  state: EditorState
): boolean {
  if (entry.kind === 'file') {
    return state.workspace.mainFilePath === entry.mainFilePath
  }

  return state.workspace.rootPath === entry.rootPath
}
