import { useEffect, useRef, useState } from 'react'
import type { Dispatch, MutableRefObject, SetStateAction } from 'react'

import type { EditorState } from '../editor/state'
import {
  openEditorSourceFile,
  switchEditorWorkspaceMainFile
} from '../editor/state'
import type {
  PersistedRecentEntry,
  PersistedWorkspaceOpenResult,
  PersistedWorkspaceRecord,
  WorkspaceCreateEntryRequest,
  WorkspaceDeleteEntryRequest,
  WorkspacePersistenceApi,
  WorkspaceRenameEntryRequest
} from '../../../shared/workspace-persistence'
import type { WorkspaceSidebarRecentEntry } from './ui-model'
import {
  applyPersistedWorkspaceOpenResultToState,
  createBrowsingWorkspaceRecordFromPersistedWorkspaceSession,
  createEditorStateFromPersistedWorkspaceSession,
  createPersistedRecentEntryId,
  createPersistedWorkspaceSessionFromBrowsingWorkspaceRecord,
  createPersistedWorkspaceSessionFromEditorState,
  filterPersistedRecentEntriesByRemovedIds,
  mergePersistedRecentEntries,
  removePersistedRecentEntry,
  selectNextPersistedRecentEntryAfterRemoval
} from './persistence-model'
import {
  createDraftWorkspaceOpenResult,
  createWorkspaceMainFileOpenResult,
  isBrowsingWorkspaceOpenResult
} from './open-result'

export interface WorkspaceSessionController {
  workspaceRecentEntries: PersistedRecentEntry[]
  browsingWorkspaceRecord: PersistedWorkspaceRecord | null
  hasLoadedWorkspaceSession: boolean
  applyPersistedWorkspaceOpenResult(result: PersistedWorkspaceOpenResult): void
  handleRequestOpenItem(): Promise<'file' | 'workspace' | null>
  handleCreateDraftWorkspace(): void
  handleOpenRecentEntry(entry: PersistedRecentEntry): void
  handleDeleteRecentEntry(entry: WorkspaceSidebarRecentEntry): void
  handleSwitchWorkspaceMainFile(filePath: string): void
  handleOpenWorkspaceSourceFile(filePath: string): void
  handleCreateWorkspaceEntry(request: WorkspaceCreateEntryRequest): void
  handleRenameWorkspaceEntry(request: WorkspaceRenameEntryRequest): void
  handleDeleteWorkspaceEntry(request: WorkspaceDeleteEntryRequest): void
  handleRevealWorkspacePath(path: string): void
}

export function useWorkspaceSession({
  workspacePersistence,
  editorState,
  editorStateRef,
  setEditorState,
  isWorkspaceSidebarCollapsed,
  onLoadSidebarCollapsed,
  hasDocumentIntelligence
}: {
  workspacePersistence: WorkspacePersistenceApi | undefined
  editorState: EditorState
  editorStateRef: MutableRefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  isWorkspaceSidebarCollapsed: boolean
  onLoadSidebarCollapsed(sidebarCollapsed: boolean): void
  hasDocumentIntelligence: boolean
}): WorkspaceSessionController {
  const [workspaceRecentEntries, setWorkspaceRecentEntries] = useState<
    PersistedRecentEntry[]
  >([])
  const [browsingWorkspaceRecord, setBrowsingWorkspaceRecord] =
    useState<PersistedWorkspaceRecord | null>(null)
  const browsingWorkspaceRecordRef = useRef(browsingWorkspaceRecord)
  browsingWorkspaceRecordRef.current = browsingWorkspaceRecord
  const workspaceRecentEntriesRef = useRef(workspaceRecentEntries)
  workspaceRecentEntriesRef.current = workspaceRecentEntries
  const removedRecentEntryIdsRef = useRef<Set<string>>(new Set())
  const [hasLoadedWorkspaceSession, setHasLoadedWorkspaceSession] = useState(
    () => !workspacePersistence
  )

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
          setWorkspaceRecentEntries(session.recentEntries)
          if (browsingWorkspace) {
            setBrowsingWorkspaceRecord(browsingWorkspace)
          } else {
            setBrowsingWorkspaceRecord(null)
            setEditorState(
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

    const saveTimeoutId = window.setTimeout(() => {
      const browsingWorkspace = browsingWorkspaceRecordRef.current
      const session =
        browsingWorkspace?.mainFilePath === null
          ? createPersistedWorkspaceSessionFromBrowsingWorkspaceRecord({
              record: browsingWorkspace,
              sidebarCollapsed: isWorkspaceSidebarCollapsed,
              mode: editorStateRef.current.mode === 'split' ? 'split' : 'document',
              recentEntries: workspaceRecentEntriesRef.current
            })
          : createPersistedWorkspaceSessionFromEditorState({
              state: editorStateRef.current,
              sidebarCollapsed: isWorkspaceSidebarCollapsed,
              recentEntries: workspaceRecentEntriesRef.current
            })
      const filteredSession = {
        ...session,
        recentEntries: filterPersistedRecentEntriesByRemovedIds(
          session.recentEntries,
          removedRecentEntryIdsRef.current
        )
      }

      void workspacePersistence
        .saveSession(filteredSession)
        .catch((error) => console.error('Workspace session save failed', error))
    }, 250)

    return () => {
      window.clearTimeout(saveTimeoutId)
    }
  }, [
    workspacePersistence,
    hasLoadedWorkspaceSession,
    editorState.workspace,
    editorState.mode,
    editorState.activeSourceFilePath,
    workspaceRecentEntries,
    isWorkspaceSidebarCollapsed
  ])

  function handleRequestOpenItem(): Promise<'file' | 'workspace' | null> {
    if (!workspacePersistence) {
      return Promise.resolve(null)
    }

    return workspacePersistence
      .openWorkspaceItem()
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
    applyPersistedWorkspaceOpenResult(
      createDraftWorkspaceOpenResult({
        source: '',
        now: Date.now()
      })
    )
  }

  function handleOpenRecentEntry(entry: PersistedRecentEntry): void {
    if (!workspacePersistence) {
      return
    }

    void workspacePersistence
      .openRecentEntry(entry)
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
    setEditorState(applied.state)
  }

  function handleSwitchWorkspaceMainFile(filePath: string): void {
    if (browsingWorkspaceRecord?.files[filePath]) {
      applyPersistedWorkspaceOpenResult(
        createWorkspaceMainFileOpenResult({
          workspace: browsingWorkspaceRecord,
          filePath,
          now: Date.now()
        })
      )
      return
    }

    setEditorState((currentState) => switchEditorWorkspaceMainFile(currentState, filePath))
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

  function handleCreateWorkspaceEntry(request: WorkspaceCreateEntryRequest): void {
    if (!workspacePersistence) {
      return
    }

    void workspacePersistence
      .createWorkspaceEntry(request)
      .then(applyWorkspaceMutationRecord)
      .catch((error) => console.error('Create workspace entry failed', error))
  }

  function handleRenameWorkspaceEntry(request: WorkspaceRenameEntryRequest): void {
    if (!workspacePersistence) {
      return
    }

    void workspacePersistence
      .renameWorkspaceEntry(request)
      .then(applyWorkspaceMutationRecord)
      .catch((error) => console.error('Rename workspace entry failed', error))
  }

  function handleDeleteWorkspaceEntry(request: WorkspaceDeleteEntryRequest): void {
    if (!workspacePersistence) {
      return
    }

    void workspacePersistence
      .deleteWorkspaceEntry(request)
      .then(applyWorkspaceMutationRecord)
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

  function applyWorkspaceMutationRecord(record: PersistedWorkspaceRecord | null): void {
    if (!record) {
      return
    }

    applyPersistedWorkspaceOpenResult({
      workspace: record,
      recentEntry: createRecentEntryForWorkspaceMutation(record)
    })
  }

  return {
    workspaceRecentEntries,
    browsingWorkspaceRecord,
    hasLoadedWorkspaceSession,
    applyPersistedWorkspaceOpenResult,
    handleRequestOpenItem,
    handleCreateDraftWorkspace,
    handleOpenRecentEntry,
    handleDeleteRecentEntry,
    handleSwitchWorkspaceMainFile,
    handleOpenWorkspaceSourceFile,
    handleCreateWorkspaceEntry,
    handleRenameWorkspaceEntry,
    handleDeleteWorkspaceEntry,
    handleRevealWorkspacePath
  }
}

function createRecentEntryForWorkspaceMutation(record: PersistedWorkspaceRecord): PersistedRecentEntry {
  return {
    kind: 'workspace',
    rootPath: record.rootPath,
    mainFilePath: record.mainFilePath,
    label: basename(record.rootPath),
    updatedAt: Date.now()
  }
}

function basename(path: string): string {
  const normalizedPath = path.replace(/\\/g, '/').replace(/\/+$/u, '')
  return normalizedPath.slice(normalizedPath.lastIndexOf('/') + 1)
}
