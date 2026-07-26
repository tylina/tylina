import { useCallback, useEffect, useRef, useState } from 'react'
import type { MutableRefObject } from 'react'

import type {
  PersistedRecentEntry,
  PersistedWorkspaceOpenResult,
  PersistedWorkspaceRecord,
  WorkspacePersistenceApi
} from '../../../shared/workspace-persistence'
import {
  createWorkspaceSaveRecord,
  findConcurrentWorkspaceChanges,
  isWorkspaceContentDirty,
  listWorkspaceContentDifferences
} from './durability-model'

export interface WorkspaceSaveIssue {
  kind: 'conflict' | 'read-only' | 'error'
  paths: string[]
  detail?: string
}

export interface WorkspaceDurabilityController {
  hasUnsavedChanges: boolean
  issue: WorkspaceSaveIssue | null
  save(): Promise<boolean>
  saveAs(): Promise<boolean>
  reportError(error: unknown): void
  prepareWorkspaceSwitch(persistSession: () => Promise<void>): Promise<boolean>
  prepareApplicationClose(persistSession: () => Promise<void>): Promise<boolean>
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
  recentEntry,
  diskWorkspaceRef,
  onSaveAsSuccess
}: {
  api: WorkspacePersistenceApi | undefined
  enabled: boolean
  workspace: PersistedWorkspaceRecord
  recentEntry: PersistedRecentEntry | null
  diskWorkspaceRef: MutableRefObject<PersistedWorkspaceRecord | null>
  onSaveAsSuccess(
    result: PersistedWorkspaceOpenResult,
    previousEntry: PersistedRecentEntry | null
  ): void
}): WorkspaceDurabilityController {
  const workspaceRef = useRef(workspace)
  workspaceRef.current = workspace
  const recentEntryRef = useRef(recentEntry)
  recentEntryRef.current = recentEntry
  const onSaveAsSuccessRef = useRef(onSaveAsSuccess)
  onSaveAsSuccessRef.current = onSaveAsSuccess
  const [issue, setIssue] = useState<WorkspaceSaveIssue | null>(null)
  const issueRef = useRef(issue)
  issueRef.current = issue
  const [baselineGeneration, setBaselineGeneration] = useState(0)
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve())

  const isDraft = recentEntry?.kind === 'untitled'
  const hasUnsavedChanges = Boolean(
    workspace.mainFilePath &&
      (isDraft ||
        issue ||
        isWorkspaceContentDirty({ current: workspace, baseline: diskWorkspaceRef.current }))
  )

  const updateBaseline = useCallback((next: PersistedWorkspaceRecord | null): void => {
    diskWorkspaceRef.current = next
    setBaselineGeneration((generation) => generation + 1)
  }, [diskWorkspaceRef])

  const acceptOpenedWorkspace = useCallback((result: PersistedWorkspaceOpenResult): void => {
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
    } else if (issueRef.current?.kind === 'conflict') {
      issueRef.current = null
      setIssue(null)
    }
    return conflicts
  }, [diskWorkspaceRef, updateBaseline])

  const saveExternal = useCallback((snapshot: PersistedWorkspaceRecord): Promise<boolean> => {
    if (!api) return Promise.resolve(false)
    let resolveResult: (saved: boolean) => void = () => undefined
    const resultPromise = new Promise<boolean>((resolve) => {
      resolveResult = resolve
    })
    saveQueueRef.current = saveQueueRef.current
      .catch(() => undefined)
      .then(async () => {
        const baseline = diskWorkspaceRef.current
        if (!baseline || baseline.rootPath !== snapshot.rootPath) {
          resolveResult(false)
          return
        }
        try {
          const result = await api.saveWorkspace({
            workspace: createWorkspaceSaveRecord(snapshot),
            baseline: createWorkspaceSaveRecord(baseline),
            scope: recentEntryRef.current?.kind === 'file' ? 'file' : 'workspace'
          })
          if (result.status === 'conflict') {
            const nextIssue: WorkspaceSaveIssue = {
              kind: 'conflict',
              paths: result.paths
            }
            issueRef.current = nextIssue
            setIssue(nextIssue)
            resolveResult(false)
            return
          }
          if (result.status === 'read-only') {
            const nextIssue: WorkspaceSaveIssue = {
              kind: 'read-only',
              paths: result.paths
            }
            issueRef.current = nextIssue
            setIssue(nextIssue)
            resolveResult(false)
            return
          }
          updateBaseline(result.workspace)
          issueRef.current = null
          setIssue(null)
          resolveResult(true)
        } catch (error) {
          const nextIssue: WorkspaceSaveIssue = {
            kind: 'error',
            paths: [],
            detail: error instanceof Error ? error.message : String(error)
          }
          issueRef.current = nextIssue
          setIssue(nextIssue)
          resolveResult(false)
        }
      })
    return resultPromise
  }, [api, diskWorkspaceRef, updateBaseline])

  const saveAs = useCallback(async (): Promise<boolean> => {
    if (!api) return false
    const currentWorkspace = workspaceRef.current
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
      const nextIssue: WorkspaceSaveIssue = {
        kind: 'error',
        paths: [],
        detail: error instanceof Error ? error.message : String(error)
      }
      issueRef.current = nextIssue
      setIssue(nextIssue)
      return false
    }
  }, [api, acceptOpenedWorkspace])

  const reportError = useCallback((error: unknown): void => {
    const nextIssue: WorkspaceSaveIssue = {
      kind: 'error',
      paths: [],
      detail: error instanceof Error ? error.message : String(error)
    }
    issueRef.current = nextIssue
    setIssue(nextIssue)
  }, [])

  const save = useCallback(async (): Promise<boolean> => {
    const entry = recentEntryRef.current
    if (entry?.kind === 'untitled' || issueRef.current?.kind === 'read-only') {
      return saveAs()
    }
    if (issueRef.current?.kind === 'conflict') return false
    return saveExternal(workspaceRef.current)
  }, [saveAs, saveExternal])

  const prepareWorkspaceSwitch = useCallback(async (
    persistSession: () => Promise<void>
  ): Promise<boolean> => {
    try {
      const entry = recentEntryRef.current
      if (hasUnsavedChanges && entry?.kind !== 'untitled') {
        const saved = await save()
        if (!saved) return false
      }
      await persistSession()
      return true
    } catch (error) {
      reportError(error)
      return false
    }
  }, [hasUnsavedChanges, reportError, save])

  const prepareApplicationClose = useCallback(async (
    persistSession: () => Promise<void>
  ): Promise<boolean> => {
    try {
      const entry = recentEntryRef.current
      await saveQueueRef.current.catch(() => undefined)
      if (entry?.kind !== 'untitled') {
        if (issueRef.current) return false
        const baseline = diskWorkspaceRef.current
        const current = workspaceRef.current
        if (baseline && isWorkspaceContentDirty({ current, baseline })) {
          const saved = await saveExternal(current)
          if (!saved) return false
        }
      }
      await persistSession()
      return true
    } catch (error) {
      reportError(error)
      return false
    }
  }, [diskWorkspaceRef, reportError, saveExternal])

  useEffect(() => {
    if (
      !api ||
      !enabled ||
      !workspace.mainFilePath ||
      isDraft ||
      issue?.kind === 'conflict' ||
      issue?.kind === 'read-only' ||
      !diskWorkspaceRef.current ||
      !isWorkspaceContentDirty({ current: workspace, baseline: diskWorkspaceRef.current })
    ) {
      return
    }

    const timeoutId = window.setTimeout(() => {
      void saveExternal(workspace)
    }, 500)
    return () => window.clearTimeout(timeoutId)
  }, [
    api,
    enabled,
    workspace,
    isDraft,
    issue?.kind,
    baselineGeneration,
    diskWorkspaceRef,
    saveExternal
  ])

  return {
    hasUnsavedChanges,
    issue,
    save,
    saveAs,
    reportError,
    prepareWorkspaceSwitch,
    prepareApplicationClose,
    acceptOpenedWorkspace,
    acceptDiskSnapshot
  }
}
