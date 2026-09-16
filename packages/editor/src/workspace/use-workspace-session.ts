import { useWorkspaceFolderWatch } from './use-workspace-folder-watch'
import type { PrepareRenameReferences } from './use-rename-references'
import { equalWorkspaceFolders } from '../editor/source-repository/workspace-folders'
import { createMainlessSourceOwner, type WorkspaceSourceProjection } from './mainless-source-owner'
import type { EditorSourceRuntime } from '../editor/source-repository/editor-source-runtime'
import { createEditorFileOwner } from './agent-file-owner'
import { flushSync } from 'react-dom'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Dispatch, MutableRefObject, SetStateAction } from 'react'

import type { EditorState } from '../editor/state'
import type { WorkspaceRefreshOptions } from '../editor/source-repository/editor-source-runtime'
import { remapWorkspaceCollectionEntry } from './collections-storage'
import {
  openEditorSourceFile,
  switchEditorWorkspaceMainFile,
  toggleDocumentFileFocus,
  toggleDocumentFileInvisible
} from '../editor/state'
import type {
  PersistedRecentEntry,
  PersistedWorkspaceOpenResult,
  PersistedWorkspaceRecord,
  WorkspacePersistenceApi,
  WorkspaceRenameEntryResult,
} from '@tylina/editor-host/workspace-persistence'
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
  isActiveRecentEntryForEditorState,
  isPersistedRecentEntryActive,
  resolveActiveRecentEntryKind
} from './current-entry'
import { useWorkspaceOpening } from './use-workspace-opening'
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
import { createDraftContentPersistenceGate, resolveDraftPersistenceRecord } from './draft-content-persistence'
import { createWorkspaceWriteQueue } from './workspace-write-queue'
import { acceptExternalWorkspaceConflictVersion } from './conflict-resolution'
import { createWorkspacePathActions } from './workspace-path-actions'
import { createWorkspaceEntryActions } from './workspace-entry-actions'
import { isLoadedWorkspaceFile, mergeMovedWorkspaceBaseline, mergeWorkspaceMutationBaseline, prepareWorkspaceEntryHistory } from './workspace-entry-history'
import { createDirectoryEntryAction } from './directory-entry-actions'
import { useEditorHost } from '../app/editor-host'
import type { WorkspaceSessionController } from './workspace-session-controller'
export type { WorkspaceSessionController } from './workspace-session-controller'

export function useWorkspaceSession({
  prepareRenameReferences,
  editorSourceRuntimeRef, workspaceSourceProjectionRef,
  workspacePersistence,
  workspaceIdentity,
  editorState,
  editorStateRef,
  setEditorState,
  replaceEditorState,
  switchEditorMainFile,
  isWorkspaceSidebarCollapsed,
  onLoadSidebarCollapsed,
  hasDocumentIntelligence,
  applyExternalEditorRefresh,
  finishExternalEditTransition
}: {
  prepareRenameReferences?: PrepareRenameReferences
  editorSourceRuntimeRef: MutableRefObject<EditorSourceRuntime>
  workspaceSourceProjectionRef: MutableRefObject<WorkspaceSourceProjection | null>
  workspacePersistence: WorkspacePersistenceApi | undefined
  workspaceIdentity?(): unknown
  editorState: EditorState
  editorStateRef: MutableRefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  replaceEditorState(state: EditorState, options?: WorkspaceRefreshOptions): void
  switchEditorMainFile(filePath: string): boolean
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
  const workspacePathActions = createWorkspacePathActions(workspacePersistence)
  const [workspaceRecentEntries, setWorkspaceRecentEntries] = useState<
    PersistedRecentEntry[]
  >([])
  const [browsingWorkspaceRecord, setRenderedBrowsingWorkspaceRecord] =
    useState<PersistedWorkspaceRecord | null>(null)
  const [workspaceFolderPaths, setWorkspaceFolderPaths] = useState<string[]>([])
  const workspaceFolderPathsRef = useRef(workspaceFolderPaths)
  workspaceFolderPathsRef.current = workspaceFolderPaths
  const browsingWorkspaceRecordRef = useRef(browsingWorkspaceRecord)
  browsingWorkspaceRecordRef.current = browsingWorkspaceRecord
  const mainlessSourceRef = useRef<ReturnType<typeof createMainlessSourceOwner> | null>(null)
  if (!mainlessSourceRef.current) mainlessSourceRef.current = createMainlessSourceOwner({
    runtime: editorSourceRuntimeRef, record: browsingWorkspaceRecordRef, editorState: editorStateRef,
    renderRecord: setRenderedBrowsingWorkspaceRecord, setEditorState, folderPaths: () => workspaceFolderPathsRef.current
  })
  workspaceSourceProjectionRef.current = (event) => {
    if ('snapshot' in event && event.fileSetChanged && event.snapshot.rootPath ===
      (browsingWorkspaceRecordRef.current?.rootPath ?? editorStateRef.current.workspace.rootPath) &&
      !equalWorkspaceFolders(workspaceFolderPathsRef.current, event.snapshot.folders)) {
      workspaceFolderPathsRef.current = [...event.snapshot.folders]
      setWorkspaceFolderPaths(workspaceFolderPathsRef.current)
    }
    return mainlessSourceRef.current!.project(event)
  }
  const setBrowsingWorkspaceRecord = mainlessSourceRef.current.setRecord
  const workspaceAgentEpochRef = useRef(0)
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
  const [workspaceEntryIssue, setWorkspaceEntryIssue] = useState<string | null>(null)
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
  useEffect(() => setWorkspaceEntryIssue(null), [currentWorkspaceRecord.rootPath])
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
  const currentRecentEntryRef = useRef(currentRecentEntry)
  currentRecentEntryRef.current = currentRecentEntry
  const activeRecentEntryKindRef = useRef(activeRecentEntryKind)
  activeRecentEntryKindRef.current = activeRecentEntryKind
  const currentWorkspaceRootPathRef = useRef(currentWorkspaceRecord.rootPath)
  currentWorkspaceRootPathRef.current = currentWorkspaceRecord.rootPath
  const applicationLifecycle = useEditorHost()?.applicationLifecycle
  useEffect(() => {
    if (hasLoadedWorkspaceSession) {
      applicationLifecycle?.updateWorkspaceState?.(
        currentWorkspaceRecord,
        editorState.workspace.sourceRevision
      )
    }
  }, [
    applicationLifecycle,
    currentWorkspaceRecord,
    editorState.workspace.sourceRevision,
    hasLoadedWorkspaceSession
  ])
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
  const workspaceDurability = useWorkspaceDurability({
    api: workspacePersistence,
    enabled: hasLoadedWorkspaceSession,
    workspace: currentWorkspaceRecord,
    getCurrentWorkspace: () => {
      const state = editorStateRef.current
      return browsingWorkspaceRecordRef.current ?? createPersistedWorkspaceRecord({
        workspace: state.workspace,
        activeSourceFilePath: state.activeSourceFilePath,
        documentFileNavigationPolicy: state.documentFileNavigationPolicy,
        folders: workspaceFolderPathsRef.current
      })
    },
    activeRecentEntryKind,
    recentEntry: currentRecentEntry,
    diskWorkspaceRef: diskWorkspaceRecordRef,
    writeQueue: workspaceWriteQueue,
    persistDraftWorkspace: persistWorkspaceSessionNow,
    onSaveAsSuccess: handleSaveAsSuccess,
    onMainFileRestored: (rootPath) => {
      draftContentPersistenceGateRef.current.observeMainFileRestored(rootPath)
    },
    onDraftConflictStateChange: (rootPath, conflicted) => {
      draftContentPersistenceGateRef.current.setConflictState(rootPath, conflicted)
    },
    onAcceptExternalVersion: (workspace, paths) => {
      acceptExternalWorkspaceConflictVersion({
        workspace,
        changedPaths: paths,
        browsingWorkspaceRef: browsingWorkspaceRecordRef,
        editorStateRef,
        setBrowsingWorkspace: setBrowsingWorkspaceRecord,
        setWorkspaceFolderPaths,
        replaceEditorState,
        applyExternalEditorRefresh
      })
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
    setWorkspaceFolderPaths(refreshedRecord.folders ?? [])
    if (browsingWorkspaceRecordRef.current?.rootPath === rootPath || !refreshedRecord.mainFilePath) {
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
        replaceEditorState(refreshedState, { history: 'external' })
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
            setEditorState((state) => ({ ...state, mode: session.mode }))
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

  useWorkspaceFolderWatch({ api: workspacePersistence, loaded: hasLoadedWorkspaceSession,
    workspace: currentWorkspaceRecord, kind: currentRecentEntry?.kind })

  const prepareWorkspaceSave = useCallback((): Promise<boolean> =>
    workspaceDurability.prepareWorkspaceSwitch(persistWorkspaceSessionNow), [
    persistWorkspaceSessionNow, workspaceDurability.prepareWorkspaceSwitch
  ])
  const prepareGitMutation = useCallback(async (rootPath: string): Promise<boolean> => {
    const canMutate = (): boolean => {
      const state = editorStateRef.current
      return currentRecentEntryRef.current?.kind === 'workspace' &&
        activeRecentEntryKindRef.current === 'workspace' &&
        currentWorkspaceRootPathRef.current === rootPath &&
        !(state.sourceComposition || state.documentComposition || state.sourceLensPreview ||
          state.preamblePreview || state.documentNodeDragPreview || state.documentInlineMarkupProjection)
    }
    if (!canMutate()) return false
    await workspaceWriteQueue.waitForIdle()
    if (!canMutate()) return false
    const prepared = await workspaceDurability.prepareWorkspaceSwitch(persistWorkspaceSessionNow)
    return prepared && canMutate()
  }, [editorStateRef, persistWorkspaceSessionNow, workspaceDurability.prepareWorkspaceSwitch, workspaceWriteQueue])
  const prepareApplicationClose = useCallback((): Promise<boolean> =>
    workspaceDurability.prepareApplicationClose(persistWorkspaceSessionNow), [
    persistWorkspaceSessionNow,
    workspaceDurability.prepareApplicationClose
  ])

  const openingSnapshot = useRef({ state: editorState, folders: workspaceFolderPaths, record: currentWorkspaceRecord })
  const opening = useWorkspaceOpening({
    persistence: workspacePersistence,
    lifecycle: applicationLifecycle,
    currentKind: () => activeRecentEntryKind,
    canNavigate: () => {
      const state = editorStateRef.current
      return !(state.sourceComposition || state.documentComposition || state.sourceLensPreview ||
        state.preamblePreview || state.documentNodeDragPreview || state.documentInlineMarkupProjection)
    },
    current: () => {
      if (browsingWorkspaceRecordRef.current) return browsingWorkspaceRecordRef.current
      const state = editorStateRef.current
      const folders = workspaceFolderPathsRef.current
      const previous = openingSnapshot.current
      if (previous.state.workspace !== state.workspace || previous.state.activeSourceFilePath !== state.activeSourceFilePath ||
        previous.state.documentFileNavigationPolicy !== state.documentFileNavigationPolicy || previous.folders !== folders) {
        openingSnapshot.current = { state, folders, record: createPersistedWorkspaceRecord({
          workspace: state.workspace, activeSourceFilePath: state.activeSourceFilePath,
          documentFileNavigationPolicy: state.documentFileNavigationPolicy, folders
        }) }
      }
      return openingSnapshot.current.record
    },
    sourceRevision: () => editorStateRef.current.workspace.sourceRevision,
    prepare: prepareWorkspaceSave,
    apply: applyPersistedWorkspaceOpenResult,
    navigate(workspace) {
      if (browsingWorkspaceRecordRef.current || workspace.mainFilePath === null) {
        if (workspace.mainFilePath === null) setBrowsingWorkspaceRecord(workspace)
        else applyPersistedWorkspaceOpenResult({ workspace, recentEntry: {
          ...(workspaceRecentEntriesRef.current.find((entry) => entry.rootPath === workspace.rootPath) ??
            createWorkspaceMainFileOpenResult({ workspace, filePath: workspace.mainFilePath, now: Date.now() }).recentEntry),
          mainFilePath: workspace.mainFilePath
        } })
        return true
      }
      const current = editorStateRef.current
      const newFiles = Object.values(workspace.files).filter((file) => !current.workspace.files[file.path])
      const materialized = newFiles.length ? { ...current, workspace: { ...current.workspace,
        files: workspace.files, sourceRevision: current.workspace.sourceRevision + 1 } } : current
      let next = materialized.workspace.mainFilePath === workspace.mainFilePath ? materialized
        : switchEditorWorkspaceMainFile(materialized, workspace.mainFilePath)
      if (workspace.activeSourceFilePath && workspace.activeSourceFilePath !== next.activeSourceFilePath) {
        next = openEditorSourceFile(next, workspace.activeSourceFilePath)
      }
      if (next !== current) {
        const baseline = diskWorkspaceRecordRef.current
        if (baseline?.rootPath === workspace.rootPath && newFiles.length) {
          diskWorkspaceRecordRef.current = { ...baseline, files: { ...baseline.files,
            ...Object.fromEntries(newFiles.map((file) => [file.path, file])) } }
        }
        if (next.workspace !== current.workspace) replaceEditorState(next)
        else setEditorState(next)
      }
      return next.workspace.mainFilePath === workspace.mainFilePath && next.activeSourceFilePath === workspace.activeSourceFilePath
    }
  })
  const { handleRequestOpenItem, handleOpenTypstPath, handleCreateDraftWorkspace, handleOpenRecentEntry } = opening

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

  async function handleDeleteRecentEntry(entry: WorkspaceSidebarRecentEntry, options?: { deleteContents: boolean }): Promise<void> {
    if (!workspacePersistence) throw new Error('Workspace storage is unavailable')
    const activeRoot = browsingWorkspaceRecordRef.current?.rootPath ?? editorStateRef.current.workspace.rootPath
    if (entry.rootPath === activeRoot) {
      if (!await prepareWorkspaceSave()) throw new Error('Save the current workspace before deleting it.')
      // Leave the target before deleting it so queued autosaves cannot recreate it.
      const next = options?.deleteContents ? null : selectNextPersistedRecentEntryAfterRemoval(
        removePersistedRecentEntry(workspaceRecentEntriesRef.current, entry), entry)
      const replacement = next ? await workspacePersistence.openRecentEntry(next) : null
      flushSync(() => replacement ? applyPersistedWorkspaceOpenResult(replacement) : openEmptyDraftWorkspace())
      await persistWorkspaceSessionNow()
    }
    await workspaceWriteQueue.run(() => workspacePersistence.deleteRecentEntry(entry, options))
    removedRecentEntryIdsRef.current.add(createPersistedRecentEntryId(entry))
    const next = removePersistedRecentEntry(workspaceRecentEntriesRef.current, entry)
    workspaceRecentEntriesRef.current = next
    setWorkspaceRecentEntries(next)
    await persistWorkspaceSessionNow()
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
        void remapWorkspaceCollectionEntry(entry, result.entry).catch((error) => console.error('Rename workspace grouping failed', error))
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

  function openEmptyDraftWorkspace(): void {
    applyPersistedWorkspaceOpenResult(
      createDraftWorkspaceOpenResult({
        source: '',
        now: Date.now()
      })
    )
  }

  function applyPersistedWorkspaceOpenResult(result: PersistedWorkspaceOpenResult): void {
    workspaceAgentEpochRef.current += 1
    opening.invalidate()
    workspaceDurability.acceptOpenedWorkspace(result)
    setWorkspaceFolderPaths(
      result.recentEntry.kind !== 'file' ? result.workspace.folders ?? [] : []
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

  function handleSwitchWorkspaceMainFile(filePath: string, signal?: AbortSignal): Promise<boolean> {
    if (signal?.aborted) return Promise.resolve(false)
    finishExternalEditTransition?.()
    return openWorkspaceSourceFile({
      filePath,
      editorFileTarget: 'main',
      signal,
      workspacePersistence,
      browsingWorkspaceRef: browsingWorkspaceRecordRef,
      setBrowsingWorkspace: setBrowsingWorkspaceRecord,
      editorStateRef,
      setEditorState,
      replaceEditorState,
      switchEditorMainFile,
      diskWorkspaceRef: diskWorkspaceRecordRef,
      requestGenerationRef: workspaceSourceFileOpenGenerationRef,
      onBrowsingWorkspaceFileOpened: (workspace) => {
        applyPersistedWorkspaceOpenResult(
          createWorkspaceMainFileOpenResult({ workspace, filePath, now: Date.now(), recentEntries: workspaceRecentEntriesRef.current })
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
      (entry) => entry.kind !== 'file' && entry.rootPath === nextBrowsingWorkspace.rootPath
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
    }).then((opened) => {
      if (opened && browsingWorkspaceRecordRef.current?.activeSourceFilePath === filePath) {
        setEditorState((state) => ({ ...state, mode: 'split' }))
      }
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

  const agentFileOwner = workspacePersistence && hasLoadedWorkspaceSession && applyExternalEditorRefresh
      ? createEditorFileOwner({ api: workspacePersistence, editorStateRef, browsingWorkspaceRef: browsingWorkspaceRecordRef,
        diskWorkspaceRef: diskWorkspaceRecordRef, folderPathsRef: workspaceFolderPathsRef,
        identity: () => `${workspaceIdentity?.()}\u0000${workspaceAgentEpochRef.current}`,
        setBrowsingWorkspace: setBrowsingWorkspaceRecord, setFolderPaths: setWorkspaceFolderPaths, replaceEditorState,
        canEditBrowsingWorkspace: () => !editorSourceRuntimeRef.current.repository.hasActiveComposition(),
        applyExternalRefresh: applyExternalEditorRefresh, persist: workspaceDurability.persistCurrent }) : undefined

  const {
    handleCreateWorkspaceEntry, handleRenameWorkspaceEntry, handleMoveWorkspaceEntry,
    handleImportWorkspaceEntries, handleImportWorkspaceFiles, handleDeleteWorkspaceEntry, handleCopyWorkspaceText
  } = createWorkspaceEntryActions({
    api: workspacePersistence,
    onIssue: (rootPath, detail) => {
      const currentRoot = browsingWorkspaceRecordRef.current?.rootPath ?? editorStateRef.current.workspace.rootPath
      if (currentRoot === rootPath) setWorkspaceEntryIssue(detail)
    },
    prepare: () => workspaceDurability.prepareWorkspaceSwitch(persistWorkspaceSessionNow),
    queue: workspaceWriteQueue,
    preparePath: agentFileOwner ? (request) => prepareWorkspaceEntryHistory(agentFileOwner, request) : undefined,
    directoryAction: agentFileOwner ? createDirectoryEntryAction(agentFileOwner, prepareRenameReferences) : undefined,
    applyRecord: applyWorkspaceMutationRecord,
    applyRename: applyWorkspaceRenameMutationResult
  })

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

    record = mergeWorkspaceMutationBaseline(previousDisk, record)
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
    setWorkspaceFolderPaths(reconciledRecord.folders ?? [])
    const history: WorkspaceRefreshOptions = deletedPath && currentRecord.folders?.includes(deletedPath)
      ? {} : { history: 'external' }

    if (currentBrowsingWorkspace?.rootPath === record.rootPath || !reconciledRecord.mainFilePath) {
      setBrowsingWorkspaceRecord(reconciledRecord, history)
    } else {
      const refreshedState = applyWorkspaceFolderRefreshToEditorState(currentState, reconciledRecord)
      if (refreshedState !== currentState) {
        replaceEditorState(refreshedState, history)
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
      setBrowsingWorkspaceRecord(remapPersistedWorkspaceRecordPaths(currentBrowsingWorkspace, pathMove),
        isLoadedWorkspaceFile(currentBrowsingWorkspace, pathMove.fromPath) ? { history: 'external' } : {})
    } else if (editorStateRef.current.workspace.rootPath === workspace.rootPath) {
      const current = editorStateRef.current
      const loadedFile = isLoadedWorkspaceFile(current.workspace, pathMove.fromPath)
      replaceEditorState(remapEditorWorkspacePaths(current, pathMove), loadedFile ? { history: 'external' } : {})
    }

    const previousDisk = diskWorkspaceRecordRef.current
    if (previousDisk?.rootPath === workspace.rootPath) {
      diskWorkspaceRecordRef.current = mergeMovedWorkspaceBaseline(previousDisk, workspace, pathMove)
    }
    setWorkspaceFolderPaths(workspace.folders ?? [])

    updateRecentEntryAfterWorkspaceMutation(workspace)
  }

  function updateRecentEntryAfterWorkspaceMutation(
    workspace: PersistedWorkspaceRecord
  ): void {
    const currentRecentEntry = workspaceRecentEntriesRef.current.find(
      (entry) => entry.kind !== 'file' && entry.rootPath === workspace.rootPath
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
    workspaceEntryIssue, dismissWorkspaceEntryIssue: () => setWorkspaceEntryIssue(null),
    getMainlessHistoryTarget: mainlessSourceRef.current.historyTarget,
    agentFileOwner,
    workspaceRecentEntries,
    browsingWorkspaceRecord,
    activeRecentEntryKind,
    workspaceFolderPaths,
    hasLoadedWorkspaceSession,
    hasUnsavedChanges: workspaceDurability.hasUnsavedChanges,
    workspaceSaveIssue: workspaceDurability.issue,
    applyPersistedWorkspaceOpenResult,
    handleOpenPreparedWorkspace: opening.handleOpenPreparedWorkspace,
    prepareApplicationClose,
    prepareWorkspaceSave,
    prepareGitMutation,
    handleOpenTypstPath,
    handleRequestOpenItem,
    handleSaveWorkspace: workspaceDurability.save,
    handleSaveWorkspaceAs: workspaceDurability.saveAs,
    handleUseExternalConflictVersion:
      workspaceDurability.resolveConflictWithExternal,
    handleKeepCurrentConflictVersion:
      workspaceDurability.resolveConflictWithCurrent,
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
    handleImportWorkspaceFiles,
    handleDeleteWorkspaceEntry,
    handleRevealWorkspacePath: workspacePathActions.reveal,
    handleShowWorkspacePathInfo: workspacePathActions.showInfo,
    handleOpenWorkspacePath: workspacePathActions.open,
    handleCopyWorkspacePath: workspacePathActions.copy,
    handleCopyWorkspaceText
  }
}
