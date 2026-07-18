import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Dispatch, MutableRefObject, SetStateAction } from 'react'

import type { EditorState } from '../editor/state'
import {
  normalizeDocumentFileNavigationPolicy,
  openEditorSourceFile,
  switchEditorWorkspaceMainFile,
  toggleDocumentFileFocus,
  toggleDocumentFileFocusPolicy,
  toggleDocumentFileInvisible,
  toggleDocumentFileInvisiblePolicy
} from '../editor/state'
import type {
  PersistedRecentEntry,
  PersistedWorkspaceOpenResult,
  PersistedWorkspaceRecord,
  WorkspaceCreateEntryRequest,
  WorkspaceDeleteEntryRequest,
  WorkspaceImportEntriesRequest,
  WorkspaceMoveEntryRequest,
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
  updateRecentDocumentFileNavigationPolicy as createUpdatedRecentDocumentFileNavigationPolicy
} from './document-file-navigation'
import { isPersistedRecentEntryActive } from './current-entry'
import {
  useWorkspaceDurability,
  type WorkspaceSaveIssue
} from './use-workspace-durability'
import {
  useInitializeWorkspaceDiskBaseline,
  usePersistWorkspaceSession
} from './session-persistence'
import {
  useWorkspaceFolderChanges,
  type WorkspaceFolderDiskChange
} from './use-workspace-folder-changes'

export interface WorkspaceSessionController {
  workspaceRecentEntries: PersistedRecentEntry[]
  browsingWorkspaceRecord: PersistedWorkspaceRecord | null
  workspaceFolderPaths: string[]
  hasLoadedWorkspaceSession: boolean
  hasUnsavedChanges: boolean
  workspaceSaveIssue: WorkspaceSaveIssue | null
  applyPersistedWorkspaceOpenResult(result: PersistedWorkspaceOpenResult): void
  handleRequestOpenItem(): Promise<'file' | 'workspace' | null>
  handleSaveWorkspace(): Promise<boolean>
  handleSaveWorkspaceAs(): Promise<boolean>
  handleCreateDraftWorkspace(): void
  handleOpenRecentEntry(entry: PersistedRecentEntry): void
  handleDeleteRecentEntry(entry: WorkspaceSidebarRecentEntry): void
  handleRenameRecentEntry(entry: WorkspaceSidebarRecentEntry, name: string): void
  handleSwitchWorkspaceMainFile(filePath: string): void
  handleToggleWorkspaceMainFile(filePath: string): void
  handleOpenWorkspaceSourceFile(filePath: string): void
  handleToggleDocumentFileInvisible(filePath: string): void
  handleToggleDocumentFileFocus(filePath: string): void
  handleCreateWorkspaceEntry(request: WorkspaceCreateEntryRequest): void
  handleRenameWorkspaceEntry(request: WorkspaceRenameEntryRequest): void
  handleMoveWorkspaceEntry(request: WorkspaceMoveEntryRequest): void
  handleImportWorkspaceEntries(request: WorkspaceImportEntriesRequest): void
  handleDeleteWorkspaceEntry(request: WorkspaceDeleteEntryRequest): void
  handleRevealWorkspacePath(path: string): void
  handleShowWorkspacePathInfo(path: string): void
  handleOpenWorkspacePath(path: string): void
  handleCopyWorkspaceText(text: string): void
}

export function useWorkspaceSession({
  workspacePersistence,
  editorState,
  editorStateRef,
  setEditorState,
  replaceEditorState,
  switchEditorMainFile,
  isWorkspaceSidebarCollapsed,
  onLoadSidebarCollapsed,
  hasDocumentIntelligence
}: {
  workspacePersistence: WorkspacePersistenceApi | undefined
  editorState: EditorState
  editorStateRef: MutableRefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  replaceEditorState(state: EditorState): void
  switchEditorMainFile(filePath: string): void
  isWorkspaceSidebarCollapsed: boolean
  onLoadSidebarCollapsed(sidebarCollapsed: boolean): void
  hasDocumentIntelligence: boolean
}): WorkspaceSessionController {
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
  const currentRecentEntry = useMemo(
    () => workspaceRecentEntries.find((entry) =>
      isPersistedRecentEntryActive(entry, {
        rootPath: currentWorkspaceRecord.rootPath,
        mainFilePath: currentWorkspaceRecord.mainFilePath
      })
    ) ?? null,
    [workspaceRecentEntries, currentWorkspaceRecord.rootPath, currentWorkspaceRecord.mainFilePath]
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
    recentEntry: currentRecentEntry,
    diskWorkspaceRef: diskWorkspaceRecordRef,
    onSaveAsSuccess: handleSaveAsSuccess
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
    acceptDiskSnapshot: workspaceDurability.acceptDiskSnapshot
  })
  const persistWorkspaceSessionNow = usePersistWorkspaceSession({
    api: workspacePersistence,
    enabled: hasLoadedWorkspaceSession,
    editorStateRef,
    browsingWorkspaceRef: browsingWorkspaceRecordRef,
    workspaceRecentEntriesRef,
    workspaceFolderPathsRef,
    removedRecentEntryIdsRef,
    sidebarCollapsed: isWorkspaceSidebarCollapsed,
    changeToken: sessionPersistenceChangeToken
  })
  const applyWorkspaceFolderDiskChange = useCallback(({
    rootPath,
    current,
    previousDisk,
    nextDisk
  }: WorkspaceFolderDiskChange): void => {
    const refreshedRecord = reconcileWorkspaceFolderSnapshot({
      current,
      previousDisk,
      nextDisk
    })
    workspaceDurability.acceptDiskSnapshot(current, nextDisk)
    setWorkspaceFolderPaths(nextDisk.folders ?? [])
    if (browsingWorkspaceRecordRef.current?.rootPath === rootPath) {
      setBrowsingWorkspaceRecord(refreshedRecord)
      return
    }
    const currentState = editorStateRef.current
    const refreshedState = applyWorkspaceFolderRefreshToEditorState(
      currentState,
      refreshedRecord
    )
    if (refreshedState !== currentState) replaceEditorState(refreshedState)
  }, [
    editorStateRef,
    replaceEditorState,
    workspaceDurability.acceptDiskSnapshot
  ])
  useWorkspaceFolderChanges({
    api: workspacePersistence,
    browsingWorkspaceRef: browsingWorkspaceRecordRef,
    editorStateRef,
    diskWorkspaceRef: diskWorkspaceRecordRef,
    refreshGenerationRef: workspaceRefreshGenerationRef,
    onChange: applyWorkspaceFolderDiskChange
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
    const isFolderWorkspace = workspaceRecentEntries.some(
      (entry) => entry.kind === 'workspace' && entry.rootPath === currentRootPath
    )
    void workspacePersistence
      .setWorkspaceFolderWatch(isFolderWorkspace ? currentRootPath : null)
      .catch((error) => console.error('Workspace folder watch failed', error))

    return () => {
      void workspacePersistence.setWorkspaceFolderWatch(null)
    }
  }, [
    workspacePersistence,
    hasLoadedWorkspaceSession,
    browsingWorkspaceRecord?.rootPath,
    editorState.workspace.rootPath,
    workspaceRecentEntries
  ])

  function handleRequestOpenItem(): Promise<'file' | 'workspace' | null> {
    if (!workspacePersistence) {
      return Promise.resolve(null)
    }

    return workspaceDurability.prepareWorkspaceSwitch(persistWorkspaceSessionNow)
      .then((ready) => ready ? workspacePersistence.openWorkspaceItem() : null)
      .then((result) => {
        if (result) {
          applyPersistedWorkspaceOpenResult(result)
          return result.recentEntry.kind === 'workspace' ? 'workspace' : 'file'
        }
        return null
      })
      .catch((error) => {
        console.error('Open workspace item failed', error)
        return null
      })
  }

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

  function handleSwitchWorkspaceMainFile(filePath: string): void {
    const currentBrowsingWorkspace = browsingWorkspaceRecordRef.current
    if (currentBrowsingWorkspace?.files[filePath]) {
      applyPersistedWorkspaceOpenResult(
        createWorkspaceMainFileOpenResult({
          workspace: currentBrowsingWorkspace,
          filePath,
          now: Date.now()
        })
      )
      return
    }

    switchEditorMainFile(filePath)
  }

  function handleToggleWorkspaceMainFile(filePath: string): void {
    const browsingWorkspace = browsingWorkspaceRecordRef.current
    if (browsingWorkspace) {
      handleSwitchWorkspaceMainFile(filePath)
      return
    }

    const currentState = editorStateRef.current
    if (currentState.workspace.mainFilePath !== filePath) {
      handleSwitchWorkspaceMainFile(filePath)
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
    if (browsingWorkspaceRecord?.files[filePath]) {
      setBrowsingWorkspaceRecord({
        ...browsingWorkspaceRecord,
        activeSourceFilePath: filePath
      })
      return
    }

    setEditorState((currentState) => openEditorSourceFile(currentState, filePath))
  }

  function handleToggleDocumentFileInvisible(filePath: string): void {
    const browsingWorkspace = browsingWorkspaceRecordRef.current
    if (browsingWorkspace?.files[filePath] && filePath.endsWith('.typ')) {
      updateBrowsingDocumentFileNavigationPolicy(
        toggleDocumentFileInvisiblePolicy(
          normalizeDocumentFileNavigationPolicy({
            policy: browsingWorkspace.documentFileNavigationPolicy,
            filePaths: Object.keys(browsingWorkspace.files)
          }),
          filePath
        )
      )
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
    if (browsingWorkspace?.files[filePath] && filePath.endsWith('.typ')) {
      updateBrowsingDocumentFileNavigationPolicy(
        toggleDocumentFileFocusPolicy(
          normalizeDocumentFileNavigationPolicy({
            policy: browsingWorkspace.documentFileNavigationPolicy,
            filePaths: Object.keys(browsingWorkspace.files)
          }),
          filePath
        )
      )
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

  function handleRevealWorkspacePath(path: string): void {
    if (!workspacePersistence) {
      return
    }

    void workspacePersistence
      .revealWorkspacePath(path)
      .catch((error) => console.error('Reveal workspace path failed', error))
  }

  function handleShowWorkspacePathInfo(path: string): void {
    if (!workspacePersistence) {
      return
    }

    void workspacePersistence
      .showWorkspacePathInfo(path)
      .catch((error) => console.error('Show workspace path info failed', error))
  }

  function handleOpenWorkspacePath(path: string): void {
    if (!workspacePersistence) {
      return
    }

    void workspacePersistence
      .openWorkspacePath(path)
      .catch((error) => console.error('Open workspace path failed', error))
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
    workspaceFolderPaths,
    hasLoadedWorkspaceSession,
    hasUnsavedChanges: workspaceDurability.hasUnsavedChanges,
    workspaceSaveIssue: workspaceDurability.issue,
    applyPersistedWorkspaceOpenResult,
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
    handleCopyWorkspaceText
  }
}

function applyWorkspaceFolderRefreshToEditorState(
  state: EditorState,
  record: PersistedWorkspaceRecord
): EditorState {
  if (
    state.workspace.rootPath !== record.rootPath ||
    !record.mainFilePath ||
    !record.files[record.mainFilePath]
  ) {
    return state
  }

  const files: EditorState['workspace']['files'] = Object.fromEntries(
    Object.entries(record.files).map(([path, file]) => [path, { ...file }])
  )
  const resources: EditorState['workspace']['resources'] = Object.fromEntries(
    Object.entries(record.resources).map(([path, resource]) => [path, { ...resource }])
  )
  const hasFilesChanged = !areWorkspaceFileRecordsEqual(state.workspace.files, files)
  const hasResourcesChanged = !areWorkspaceResourceRecordsEqual(state.workspace.resources, resources)
  const mainFilePath = record.mainFilePath
  const activeSourceFilePath =
    record.activeSourceFilePath && files[record.activeSourceFilePath]
      ? record.activeSourceFilePath
      : files[state.activeSourceFilePath]
        ? state.activeSourceFilePath
        : mainFilePath
  if (
    !hasFilesChanged &&
    !hasResourcesChanged &&
    state.workspace.mainFilePath === mainFilePath &&
    state.activeSourceFilePath === activeSourceFilePath
  ) {
    return state
  }

  return {
    ...state,
    activeSourceFilePath,
    documentFileNavigationPolicy: normalizeDocumentFileNavigationPolicy({
      policy: record.documentFileNavigationPolicy ?? state.documentFileNavigationPolicy,
      filePaths: Object.keys(files)
    }),
    workspace: {
      ...state.workspace,
      mainFilePath,
      files,
      resources,
      sourceRevision: state.workspace.sourceRevision + 1
    }
  }
}

function areWorkspaceFileRecordsEqual(
  left: EditorState['workspace']['files'],
  right: PersistedWorkspaceRecord['files']
): boolean {
  const paths = Object.keys(left)
  return (
    paths.length === Object.keys(right).length &&
    paths.every((path) => left[path]?.contents === right[path]?.contents)
  )
}

function areWorkspaceResourceRecordsEqual(
  left: EditorState['workspace']['resources'],
  right: PersistedWorkspaceRecord['resources']
): boolean {
  const paths = Object.keys(left)
  return (
    paths.length === Object.keys(right).length &&
    paths.every(
      (path) =>
        left[path]?.kind === right[path]?.kind &&
        left[path]?.contentsBase64 === right[path]?.contentsBase64
    )
  )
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
