import { useCallback, useEffect, useRef, useState } from 'react'
import type { JSX } from 'react'
import type { WorkspaceState } from '@tylina/document-intelligence'

import type {
  WorkspaceHistoryApi,
  WorkspaceHistoryEntry,
  WorkspaceHistoryVersion
} from '../../../shared/workspace-history'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import { createWorkspaceHistoryRecordRequest, createWorkspaceHistoryRestorePlan } from './model'
import { useWorkspaceHistoryVisualDiff } from './use-visual-diff'
import type { WorkspaceHistoryVisualDiffProvider } from './visual-diff'
import { WorkspaceHistoryModal } from './ui'

export function WorkspaceHistoryRuntime({
  api,
  documentIntelligence,
  workspace,
  repository,
  available,
  openRequestId = 0,
  recoveryRequired = false,
  canRestore,
  onRestoreApplied
}: {
  api: WorkspaceHistoryApi | undefined
  documentIntelligence?: WorkspaceHistoryVisualDiffProvider
  workspace: WorkspaceState
  repository: MonacoWorkspaceSourceRepository
  available: boolean
  openRequestId?: number
  recoveryRequired?: boolean
  canRestore: boolean
  onRestoreApplied(): void
}): JSX.Element | null {
  const [isOpen, setIsOpen] = useState(false)
  const [entries, setEntries] = useState<WorkspaceHistoryEntry[]>([])
  const [version, setVersion] = useState<WorkspaceHistoryVersion | null>(null)
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null)
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null)
  const [diffView, setDiffView] = useState<'visual' | 'source'>('visual')
  const [stage, setStage] = useState<'idle' | 'loading' | 'restoring'>('idle')
  const [message, setMessage] = useState('')
  const rootPathRef = useRef(workspace.rootPath)
  const recoveryRequiredRef = useRef(false)
  const currentWorkspaceRootRef = useRef(workspace.rootPath)
  const latestRecordRequestRef = useRef<ReturnType<
    typeof createWorkspaceHistoryRecordRequest
  > | null>(null)
  const listGenerationRef = useRef(0)
  const isOpenRef = useRef(isOpen)
  isOpenRef.current = isOpen
  currentWorkspaceRootRef.current = workspace.rootPath

  const loadVersion = useCallback((entryId: string): void => {
    if (!api) return
    const rootPath = workspace.rootPath
    const generation = listGenerationRef.current + 1
    listGenerationRef.current = generation
    setSelectedEntryId(entryId)
    setVersion(null)
    setSelectedFilePath(null)
    setDiffView('visual')
    setStage('loading')
    setMessage('')
    void api.read({ rootPath, id: entryId }).then((nextVersion) => {
      if (
        listGenerationRef.current !== generation ||
        currentWorkspaceRootRef.current !== rootPath
      ) return
      setVersion(nextVersion)
      setSelectedFilePath(nextVersion?.entry.changes[0]?.path ?? null)
      setStage('idle')
      if (!nextVersion) setMessage('unavailable')
    }).catch((error: unknown) => {
      if (listGenerationRef.current !== generation) return
      setStage('idle')
      setMessage(error instanceof Error ? error.message : 'Version history failed')
    })
  }, [api, workspace.rootPath])

  const loadEntries = useCallback((reset = false): void => {
    if (!api || !available) return
    const rootPath = workspace.rootPath
    const generation = listGenerationRef.current + 1
    listGenerationRef.current = generation
    if (reset) {
      setEntries([])
      setVersion(null)
      setSelectedEntryId(null)
      setSelectedFilePath(null)
    }
    setStage('loading')
    setMessage('')
    void api.list(rootPath).then((nextEntries) => {
      if (
        listGenerationRef.current !== generation ||
        currentWorkspaceRootRef.current !== rootPath
      ) return
      setEntries(nextEntries)
      const nextSelectedId = nextEntries.some((entry) => entry.id === selectedEntryId)
        ? selectedEntryId
        : nextEntries[0]?.id ?? null
      setSelectedEntryId(nextSelectedId)
      setStage('idle')
      if (nextSelectedId) loadVersion(nextSelectedId)
      else {
        setVersion(null)
        setSelectedFilePath(null)
      }
    }).catch((error: unknown) => {
      if (listGenerationRef.current !== generation) return
      setStage('idle')
      setMessage(error instanceof Error ? error.message : 'Version history failed')
    })
  }, [api, available, loadVersion, selectedEntryId, workspace.rootPath])

  useEffect(() => {
    if (!api) return
    return api.onShow(() => {
      if (available) setIsOpen(true)
    })
  }, [api, available])

  useEffect(() => {
    if (openRequestId > 0 && available) setIsOpen(true)
  }, [available, openRequestId])

  useEffect(() => {
    if (!available) setIsOpen(false)
  }, [available])

  useEffect(() => {
    if (!isOpen) return
    loadEntries(true)
  }, [isOpen, workspace.rootPath])

  useEffect(() => {
    if (!api) return
    if (!available) {
      const previousRequest = latestRecordRequestRef.current
      latestRecordRequestRef.current = null
      rootPathRef.current = workspace.rootPath
      if (previousRequest) {
        void api.record(previousRequest).catch((error) =>
          console.error('Workspace history final record failed', error)
        )
      }
      return
    }
    const rootChanged = rootPathRef.current !== workspace.rootPath
    const recoveryActivated = recoveryRequired && !recoveryRequiredRef.current
    rootPathRef.current = workspace.rootPath
    recoveryRequiredRef.current = recoveryRequired
    const request = createWorkspaceHistoryRecordRequest(workspace)
    const previousRequest = latestRecordRequestRef.current
    latestRecordRequestRef.current = request
    if (!request) {
      if (previousRequest) {
        void api.record(previousRequest).catch((error) =>
          console.error('Workspace history final record failed', error)
        )
      }
      return
    }
    if (previousRequest && previousRequest.rootPath !== request.rootPath) {
      void api.record(previousRequest).catch((error) =>
        console.error('Workspace history final record failed', error)
      )
    }
    const record = (): void => {
      void api.record(request).then((entry) => {
        if (entry && isOpenRef.current) loadEntries()
      }).catch((error) => console.error('Workspace history record failed', error))
    }
    if (rootChanged || workspace.sourceRevision === 0 || recoveryActivated) {
      record()
      return
    }
    const timeoutId = window.setTimeout(record, recoveryRequired ? 300 : 1_200)
    return () => window.clearTimeout(timeoutId)
  }, [
    api,
    available,
    workspace.rootPath,
    workspace.mainFilePath,
    workspace.sourceRevision,
    recoveryRequired
  ])

  useEffect(() => {
    if (!api) return
    const recordLatest = (): void => {
      const request = latestRecordRequestRef.current
      if (request) {
        void api.record(request).catch((error) =>
          console.error('Workspace history final record failed', error)
        )
      }
    }
    window.addEventListener('beforeunload', recordLatest)
    return () => {
      window.removeEventListener('beforeunload', recordLatest)
      recordLatest()
    }
  }, [api])

  const visualDiffState = useWorkspaceHistoryVisualDiff({
    provider: documentIntelligence,
    workspace,
    version,
    filePath: selectedFilePath
  })

  if (!api || !isOpen) return null

  const restore = (): void => {
    if (!version || stage !== 'idle') return
    if (!canRestore || repository.hasActiveComposition()) {
      setMessage('busy')
      return
    }
    const plan = createWorkspaceHistoryRestorePlan({
      snapshot: repository.getSnapshot(),
      version
    })
    if (plan.status === 'incompatible') {
      setMessage('incompatible')
      return
    }
    if (plan.status === 'noop') {
      setMessage('restored')
      return
    }
    setStage('restoring')
    const result = repository.applyWorkspaceTextEdit(plan.command)
    if (result.status === 'stale' || result.status === 'invalid') {
      setMessage(result.status === 'invalid' ? result.reason : 'Version became stale')
      setStage('idle')
      return
    }
    onRestoreApplied()
    setMessage('restored')
    setStage('idle')
  }

  return (
    <WorkspaceHistoryModal
      workspaceRootPath={workspace.rootPath}
      entries={entries}
      version={version}
      selectedEntryId={selectedEntryId}
      selectedFilePath={selectedFilePath}
      diffView={diffView}
      visualDiffState={visualDiffState}
      stage={stage}
      message={message}
      onClose={() => {
        listGenerationRef.current += 1
        setIsOpen(false)
      }}
      onSelectEntry={loadVersion}
      onSelectFile={(filePath) => {
        setSelectedFilePath(filePath)
        setDiffView('visual')
      }}
      onSelectDiffView={setDiffView}
      onRestore={restore}
    />
  )
}
