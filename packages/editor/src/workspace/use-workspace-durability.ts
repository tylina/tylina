import { useCallback, useEffect, useRef, useState } from 'react'
import type { MutableRefObject } from 'react'
import { useWorkspaceAutosave } from './use-workspace-autosave'

import type {
  PersistedRecentEntry,
  PersistedWorkspaceOpenResult,
  PersistedWorkspaceRecord,
  WorkspacePersistenceApi,
  WorkspaceSessionSaveResult
} from '@tylina/editor-host/workspace-persistence'
import {
  applyExternalWorkspaceConflictVersion,
  createWorkspaceSaveRecord,
  findConcurrentWorkspaceChanges,
  isWorkspaceContentDirty,
  listWorkspaceContentDifferences
} from './durability-model'
import type { WorkspaceWriteQueue } from './workspace-write-queue'

export interface WorkspaceSaveIssue {
  kind: 'conflict' | 'read-only' | 'missing' | 'parent-missing' | 'error'
  paths: string[]
  detail?: string
}

export interface WorkspaceDurabilityController {
  hasUnsavedChanges: boolean
  issue: WorkspaceSaveIssue | null
  save(): Promise<boolean>
  saveAs(): Promise<boolean>
  persistCurrent(): Promise<boolean>
  resolveConflictWithExternal(): boolean
  resolveConflictWithCurrent(): Promise<boolean>
  reportError(error: unknown): void
  markMainFileMissing(mainFilePath: string): void
  prepareWorkspaceSwitch(persistSession: () => Promise<unknown>): Promise<boolean>
  prepareApplicationClose(persistSession: () => Promise<unknown>): Promise<boolean>
  acceptOpenedWorkspace(result: PersistedWorkspaceOpenResult): void
  acceptDiskSnapshot(
    current: PersistedWorkspaceRecord,
    nextDisk: PersistedWorkspaceRecord
  ): string[]
}

export function useWorkspaceDurability({
  api,
  enabled,
  workspace,
  getCurrentWorkspace,
  activeRecentEntryKind,
  recentEntry,
  diskWorkspaceRef,
  writeQueue,
  onSaveAsSuccess,
  onMainFileRestored,
  persistDraftWorkspace,
  onAcceptExternalVersion,
  onDraftConflictStateChange
}: {
  api: WorkspacePersistenceApi | undefined
  enabled: boolean
  workspace: PersistedWorkspaceRecord
  getCurrentWorkspace(): PersistedWorkspaceRecord
  activeRecentEntryKind: PersistedRecentEntry['kind']
  recentEntry: PersistedRecentEntry | null
  diskWorkspaceRef: MutableRefObject<PersistedWorkspaceRecord | null>
  writeQueue: WorkspaceWriteQueue
  onSaveAsSuccess(
    result: PersistedWorkspaceOpenResult,
    previousEntry: PersistedRecentEntry | null
  ): void
  onMainFileRestored(rootPath: string): void
  persistDraftWorkspace?(): Promise<WorkspaceSessionSaveResult>
  onAcceptExternalVersion?(
    workspace: PersistedWorkspaceRecord,
    paths: readonly string[]
  ): void
  onDraftConflictStateChange?(rootPath: string, conflicted: boolean): void
}): WorkspaceDurabilityController {
  const getCurrentWorkspaceRef = useRef(getCurrentWorkspace)
  getCurrentWorkspaceRef.current = getCurrentWorkspace
  const workspaceGeneration = useRef(0)
  useEffect(() => () => { workspaceGeneration.current += 1 }, [])
  const captureWorkspaceLifetime = useCallback((rootPath: string) => {
    const generation = workspaceGeneration.current
    return () => generation === workspaceGeneration.current && getCurrentWorkspaceRef.current().rootPath === rootPath
  }, [])
  const recentEntryRef = useRef(recentEntry)
  recentEntryRef.current = recentEntry
  const activeRecentEntryKindRef = useRef(activeRecentEntryKind)
  activeRecentEntryKindRef.current = activeRecentEntryKind
  const onSaveAsSuccessRef = useRef(onSaveAsSuccess)
  onSaveAsSuccessRef.current = onSaveAsSuccess
  const onMainFileRestoredRef = useRef(onMainFileRestored)
  onMainFileRestoredRef.current = onMainFileRestored
  const persistDraftWorkspaceRef = useRef(persistDraftWorkspace)
  persistDraftWorkspaceRef.current = persistDraftWorkspace
  const onAcceptExternalVersionRef = useRef(onAcceptExternalVersion)
  onAcceptExternalVersionRef.current = onAcceptExternalVersion
  const onDraftConflictStateChangeRef = useRef(onDraftConflictStateChange)
  onDraftConflictStateChangeRef.current = onDraftConflictStateChange
  const [issue, setIssue] = useState<WorkspaceSaveIssue | null>(null)
  const issueRef = useRef(issue)
  issueRef.current = issue
  const [, setBaselineGeneration] = useState(0)

  const isDraft = activeRecentEntryKind === 'untitled'
  const hasUnsavedChanges = Boolean(
    isDraft || issue || isWorkspaceContentDirty({ current: workspace, baseline: diskWorkspaceRef.current })
  )

  const updateBaseline = useCallback((next: PersistedWorkspaceRecord | null): void => {
    diskWorkspaceRef.current = next
    setBaselineGeneration((generation) => generation + 1)
  }, [diskWorkspaceRef])

  const acceptOpenedWorkspace = useCallback((result: PersistedWorkspaceOpenResult): void => {
    workspaceGeneration.current += 1
    setIssue(null)
    issueRef.current = null
    updateBaseline(result.recentEntry.kind === 'untitled' ? null : result.workspace)
  }, [updateBaseline])

  const acceptDiskSnapshot = useCallback((
    current: PersistedWorkspaceRecord,
    nextDisk: PersistedWorkspaceRecord
  ): string[] => {
    const previousDisk = diskWorkspaceRef.current
    const conflicts = previousDisk
      ? findConcurrentWorkspaceChanges({ current, previousDisk, nextDisk })
      : listWorkspaceContentDifferences(current, nextDisk)
    updateBaseline(nextDisk)
    if (conflicts.length > 0) {
      const nextIssue: WorkspaceSaveIssue = { kind: 'conflict', paths: conflicts }
      issueRef.current = nextIssue
      setIssue(nextIssue)
    } else if (
      issueRef.current?.kind === 'conflict' ||
      issueRef.current?.kind === 'missing' ||
      issueRef.current?.kind === 'parent-missing'
    ) {
      issueRef.current = null
      setIssue(null)
    }
    return conflicts
  }, [diskWorkspaceRef, updateBaseline])

  const saveExternal = useCallback((
    snapshot: PersistedWorkspaceRecord,
    { onlyIfDirty = false }: { onlyIfDirty?: boolean } = {}
  ): Promise<boolean> => {
    if (!api) return Promise.resolve(false)
    const isCurrent = captureWorkspaceLifetime(snapshot.rootPath)
    return writeQueue.run(async () => {
      if (!isCurrent()) return false
      if (
        issueRef.current?.kind === 'missing' ||
        issueRef.current?.kind === 'parent-missing'
      ) {
        return false
      }
      const baseline = diskWorkspaceRef.current
      if (!baseline || baseline.rootPath !== snapshot.rootPath) {
        return false
      }
      // A save can wait behind another explicit or automatic write. Coalesce at
      // execution time so an admitted newer edit is never replaced by its queued snapshot.
      const current = getCurrentWorkspaceRef.current()
      if (current.rootPath !== snapshot.rootPath) return false
      if (onlyIfDirty && !isWorkspaceContentDirty({ current, baseline })) {
        if (issueRef.current?.kind === 'error') {
          issueRef.current = null
          setIssue(null)
        }
        return true
      }
      try {
        const workspaceToSave = createWorkspaceSaveRecord(current)
        const baselineToSave = createWorkspaceSaveRecord(baseline)
        const result = await api.saveWorkspace({
          workspace: workspaceToSave,
          baseline: baselineToSave,
          scope: activeRecentEntryKindRef.current === 'file' ? 'file' : 'workspace'
        })
        if (!isCurrent()) return false
        if (
          result.status !== 'saved' &&
          isMissingWorkspaceSaveIssue(issueRef.current)
        ) {
          return false
        }
        if (result.status === 'conflict') {
          const nextIssue: WorkspaceSaveIssue = {
            kind: 'conflict',
            paths: result.paths
          }
          issueRef.current = nextIssue
          setIssue(nextIssue)
          return false
        }
        if (result.status === 'read-only') {
          const nextIssue: WorkspaceSaveIssue = {
            kind: 'read-only',
            paths: result.paths
          }
          issueRef.current = nextIssue
          setIssue(nextIssue)
          return false
        }
        updateBaseline(result.workspace)
        issueRef.current = null
        setIssue(null)
        return true
      } catch (error) {
        if (!isCurrent()) return false
        if (
          issueRef.current?.kind === 'missing' ||
          issueRef.current?.kind === 'parent-missing'
        ) {
          return false
        }
        const nextIssue: WorkspaceSaveIssue = {
          kind: 'error',
          paths: [],
          detail: error instanceof Error ? error.message : String(error)
        }
        issueRef.current = nextIssue
        setIssue(nextIssue)
        return false
      }
    })
  }, [api, captureWorkspaceLifetime, diskWorkspaceRef, updateBaseline, writeQueue])

  const resolveConflictWithExternal = useCallback((): boolean => {
    const currentIssue = issueRef.current
    const current = getCurrentWorkspaceRef.current()
    const external = diskWorkspaceRef.current
    if (
      currentIssue?.kind !== 'conflict' ||
      !external ||
      external.rootPath !== current.rootPath
    ) {
      return false
    }
    const resolved = applyExternalWorkspaceConflictVersion({
      current,
      external,
      paths: currentIssue.paths
    })
    onAcceptExternalVersionRef.current?.(resolved, currentIssue.paths)
    if (activeRecentEntryKindRef.current === 'untitled') {
      onDraftConflictStateChangeRef.current?.(current.rootPath, false)
    }
    issueRef.current = null
    setIssue(null)
    return true
  }, [diskWorkspaceRef])

  const resolveConflictWithCurrent = useCallback(async (): Promise<boolean> => {
    const currentIssue = issueRef.current
    const current = getCurrentWorkspaceRef.current()
    if (currentIssue?.kind !== 'conflict') return false
    if (activeRecentEntryKindRef.current !== 'untitled') {
      return saveExternal(current)
    }

    const persist = persistDraftWorkspaceRef.current
    if (!persist) return false
    const isCurrent = captureWorkspaceLifetime(current.rootPath)
    onDraftConflictStateChangeRef.current?.(current.rootPath, false)
    try {
      const result = await persist()
      if (!isCurrent()) return false
      if (result.status === 'saved') {
        updateBaseline(result.workspace)
        issueRef.current = null
        setIssue(null)
        return true
      }
    } catch {
      // Keep both conflict versions available for another explicit choice.
    }
    if (!isCurrent()) return false
    onDraftConflictStateChangeRef.current?.(current.rootPath, true)
    return false
  }, [captureWorkspaceLifetime, saveExternal, updateBaseline])

  const restoreMissingMainFile = useCallback((
    snapshot: PersistedWorkspaceRecord
  ): Promise<boolean> => {
    if (!api) return Promise.resolve(false)
    const isCurrent = captureWorkspaceLifetime(snapshot.rootPath)
    return writeQueue.run(async () => {
      if (!isCurrent()) return false
      const baseline = diskWorkspaceRef.current
      if (!baseline || baseline.rootPath !== snapshot.rootPath) {
        return false
      }
      try {
        const workspaceToRestore = createWorkspaceSaveRecord(snapshot)
        const baselineToRestore = createWorkspaceSaveRecord(baseline)
        const result = await api.restoreWorkspaceMainFile({
          workspace: workspaceToRestore,
          baseline: baselineToRestore,
          scope: activeRecentEntryKindRef.current === 'file' ? 'file' : 'workspace'
        })
        if (!isCurrent()) return false
        if (result.status !== 'restored') {
          const nextIssue: WorkspaceSaveIssue = {
            kind: result.status,
            paths: result.paths
          }
          issueRef.current = nextIssue
          setIssue(nextIssue)
          return false
        }
        updateBaseline(result.workspace)
        issueRef.current = null
        setIssue(null)
        onMainFileRestoredRef.current(snapshot.rootPath)
        return true
      } catch (error) {
        if (!isCurrent()) return false
        const nextIssue: WorkspaceSaveIssue = {
          kind: 'error',
          paths: [],
          detail: error instanceof Error ? error.message : String(error)
        }
        issueRef.current = nextIssue
        setIssue(nextIssue)
        return false
      }
    })
  }, [api, captureWorkspaceLifetime, diskWorkspaceRef, updateBaseline, writeQueue])

  const saveAs = useCallback((): Promise<boolean> => {
    if (!api) return Promise.resolve(false)
    const isCurrent = captureWorkspaceLifetime(getCurrentWorkspaceRef.current().rootPath)
    return writeQueue.run(async () => {
      if (!isCurrent()) return false
      const currentWorkspace = getCurrentWorkspaceRef.current()
      const currentEntry = recentEntryRef.current
      const mainFilePath = currentWorkspace.mainFilePath
      if (!mainFilePath) return false
      const currentName = currentEntry?.label?.trim()
      const suggestedName = currentName && currentName.toLowerCase().endsWith('.typ')
        ? currentName
        : `${currentName && currentName !== 'Untitled' ? currentName : 'Untitled'}.typ`
      try {
        const result = await api.saveWorkspaceAs({
          workspace: currentWorkspace,
          suggestedName
        })
        if (!isCurrent()) return false
        if (result.status === 'cancelled') return false
        if (result.status === 'conflict') {
          const nextIssue: WorkspaceSaveIssue = { kind: 'conflict', paths: result.paths }
          issueRef.current = nextIssue
          setIssue(nextIssue)
          return false
        }
        acceptOpenedWorkspace(result.result)
        onSaveAsSuccessRef.current(result.result, currentEntry)
        return true
      } catch (error) {
        if (!isCurrent()) return false
        const nextIssue: WorkspaceSaveIssue = {
          kind: 'error',
          paths: [],
          detail: error instanceof Error ? error.message : String(error)
        }
        issueRef.current = nextIssue
        setIssue(nextIssue)
        return false
      }
    })
  }, [api, acceptOpenedWorkspace, captureWorkspaceLifetime, writeQueue])

  const reportError = useCallback((error: unknown): void => {
    const nextIssue: WorkspaceSaveIssue = {
      kind: 'error',
      paths: [],
      detail: error instanceof Error ? error.message : String(error)
    }
    issueRef.current = nextIssue
    setIssue(nextIssue)
  }, [])

  const markMainFileMissing = useCallback((mainFilePath: string): void => {
    const current = getCurrentWorkspaceRef.current()
    if (current.mainFilePath !== mainFilePath) return
    if (!diskWorkspaceRef.current) updateBaseline(current)
    const nextIssue: WorkspaceSaveIssue = {
      kind: 'missing',
      paths: [mainFilePath]
    }
    issueRef.current = nextIssue
    setIssue(nextIssue)
  }, [diskWorkspaceRef, updateBaseline])

  const save = useCallback(async (): Promise<boolean> => {
    if (issueRef.current?.kind === 'missing') {
      return restoreMissingMainFile(getCurrentWorkspaceRef.current())
    }
    if (
      activeRecentEntryKindRef.current === 'untitled' ||
      issueRef.current?.kind === 'read-only' ||
      issueRef.current?.kind === 'parent-missing'
    ) {
      return saveAs()
    }
    if (issueRef.current?.kind === 'conflict') return false
    return saveExternal(getCurrentWorkspaceRef.current())
  }, [restoreMissingMainFile, saveAs, saveExternal])

  const persistSessionChecked = useCallback(async (persistSession: () => Promise<unknown>): Promise<boolean> => {
    const rootPathAtStart = getCurrentWorkspaceRef.current().rootPath
    const isCurrent = captureWorkspaceLifetime(rootPathAtStart)
    const issueAtStart = issueRef.current
    let result: unknown
    try { result = await persistSession() } catch (error) {
      if (!isCurrent()) return false
      throw error
    }
    if (!isCurrent()) return false
    if (typeof result === 'object' && result !== null && 'status' in result && result.status === 'conflict') {
      const rootPath = 'rootPath' in result && typeof result.rootPath === 'string'
        ? result.rootPath : getCurrentWorkspaceRef.current().rootPath
      const nextIssue: WorkspaceSaveIssue = { kind: 'conflict', paths: [rootPath] }
      issueRef.current = nextIssue
      setIssue(nextIssue)
      onDraftConflictStateChangeRef.current?.(rootPath, true)
      return false
    }
    if (typeof result === 'object' && result !== null && 'status' in result && result.status === 'saved' &&
      'workspace' in result && typeof result.workspace === 'object' && result.workspace !== null &&
      'rootPath' in result.workspace && result.workspace.rootPath === rootPathAtStart &&
      getCurrentWorkspaceRef.current().rootPath === rootPathAtStart && issueRef.current === issueAtStart && issueAtStart?.kind === 'error') {
      issueRef.current = null
      setIssue(null)
    }
    // Session metadata alone cannot confirm recovery of a failed source write.
    return issueRef.current?.kind !== 'error'
  }, [captureWorkspaceLifetime])

  const prepareWorkspaceSwitch = useCallback(async (
    persistSession: () => Promise<unknown>
  ): Promise<boolean> => {
    try {
      if (
        issueRef.current?.kind === 'missing' ||
        issueRef.current?.kind === 'parent-missing'
      ) {
        const baseline = diskWorkspaceRef.current
        if (
          baseline &&
          isWorkspaceContentDirty({ current: getCurrentWorkspaceRef.current(), baseline })
        ) return false
        return await persistSessionChecked(persistSession)
      }
      // Navigation can follow an accepted edit before React renders its dirty flag.
      // Selecting a main document controls compilation, not ownership of unsaved bytes.
      if (activeRecentEntryKindRef.current !== 'untitled' && (issueRef.current ||
        isWorkspaceContentDirty({ current: getCurrentWorkspaceRef.current(), baseline: diskWorkspaceRef.current }))) {
        const saved = await save()
        if (!saved) return false
      }
      return await persistSessionChecked(persistSession)
    } catch (error) {
      reportError(error)
      return false
    }
  }, [diskWorkspaceRef, reportError, save, persistSessionChecked])

  const prepareApplicationClose = useCallback(async (
    persistSession: () => Promise<unknown>
  ): Promise<boolean> => {
    try {
      await writeQueue.waitForIdle()
      if (
        issueRef.current?.kind === 'missing' ||
        issueRef.current?.kind === 'parent-missing'
      ) {
        const baseline = diskWorkspaceRef.current
        if (
          baseline &&
          isWorkspaceContentDirty({ current: getCurrentWorkspaceRef.current(), baseline })
        ) return false
        return await persistSessionChecked(persistSession)
      }
      if (activeRecentEntryKindRef.current !== 'untitled') {
        if (issueRef.current) return false
        const baseline = diskWorkspaceRef.current
        const current = getCurrentWorkspaceRef.current()
        if (baseline && isWorkspaceContentDirty({ current, baseline })) {
          const saved = await saveExternal(current)
          if (!saved) return false
        }
      }
      return await persistSessionChecked(persistSession)
    } catch (error) {
      reportError(error)
      return false
    }
  }, [diskWorkspaceRef, reportError, saveExternal, writeQueue, persistSessionChecked])

  const persistCurrent = useCallback(async (): Promise<boolean> => {
    if (issueRef.current && issueRef.current.kind !== 'error') return false
    const current = getCurrentWorkspaceRef.current()
    if (activeRecentEntryKindRef.current === 'untitled') {
      const persist = persistDraftWorkspaceRef.current
      if (!persist) return false
      let savedContents = false
      const accepted = await persistSessionChecked(async () => {
        const result = await persist()
        savedContents = result.status === 'saved' && result.workspace.rootPath === current.rootPath
        return result
      })
      return accepted && savedContents
    }
    return saveExternal(current)
  }, [persistSessionChecked, saveExternal])

  useWorkspaceAutosave({
    workspace: api && enabled && !isDraft && !issue &&
      diskWorkspaceRef.current && isWorkspaceContentDirty({ current: workspace, baseline: diskWorkspaceRef.current })
      ? workspace : null,
    save: (pendingWorkspace) => saveExternal(pendingWorkspace, {
      onlyIfDirty: true
    }),
    resolvePendingWorkspace: () => {
      if (!api || !enabled || activeRecentEntryKindRef.current === 'untitled' || issueRef.current) return null
      const current = getCurrentWorkspaceRef.current()
      return isWorkspaceContentDirty({ current, baseline: diskWorkspaceRef.current }) ? current : null
    }
  })

  return {
    hasUnsavedChanges,
    issue,
    save,
    saveAs,
    persistCurrent,
    resolveConflictWithExternal,
    resolveConflictWithCurrent,
    reportError,
    markMainFileMissing,
    prepareWorkspaceSwitch,
    prepareApplicationClose,
    acceptOpenedWorkspace,
    acceptDiskSnapshot
  }
}

function isMissingWorkspaceSaveIssue(issue: WorkspaceSaveIssue | null): boolean {
  return issue?.kind === 'missing' || issue?.kind === 'parent-missing'
}
