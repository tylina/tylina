import { useOwnedViewState } from '../document-tools/use-view-control'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { JSX } from 'react'
import type { WorkspaceState } from '@tylina/document-intelligence'

import type {
  WorkspaceHistoryApi,
  WorkspaceHistoryEntry,
  WorkspaceHistoryVersion
} from '@tylina/editor-host/workspace-history'
import { createWorkspacePathKey } from '@tylina/editor-host/workspace-path'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import { createWorkspaceHistoryRecordRequest, createWorkspaceHistoryRestorePlan } from './model'
import type {
  WorkspaceHistoryOpenRequest,
  WorkspaceHistoryReviewTarget
} from './open-request'
import { useWorkspaceHistoryVisualDiff } from './use-visual-diff'
import type { WorkspaceHistoryVisualDiffProvider } from './visual-diff'
import { WorkspaceHistoryModal } from './ui'
import type { GitParagraphHistoryAnchor } from '../git/paragraph-history'
import { useEditorHost } from '../app/editor-host'

export function WorkspaceHistoryRuntime({
  api,
  gitRootPath,
  documentIntelligence,
  workspace,
  repository,
  available,
  openRequest = { id: 0, target: null },
  recoveryRequired = false,
  canRestore,
  onRestoreApplied
}: {
  api: WorkspaceHistoryApi | undefined
  gitRootPath?: string
  documentIntelligence?: WorkspaceHistoryVisualDiffProvider
  workspace: WorkspaceState
  repository: MonacoWorkspaceSourceRepository
  available: boolean
  openRequest?: WorkspaceHistoryOpenRequest
  recoveryRequired?: boolean
  canRestore: boolean
  onRestoreApplied(): void
}): JSX.Element | null {
  const git = useEditorHost()?.workspaceGit
  const [historyView, setHistoryView] = useState<'edits' | 'git'>('edits')
  const [gitCommit, setGitCommit] = useState<string | null>(null)
  const [gitParagraph, setGitParagraph] = useState<GitParagraphHistoryAnchor | null>(null)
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
  const pendingOpenTargetRef = useRef<WorkspaceHistoryReviewTarget | null>(null)
  const previousOpenRequestIdRef = useRef(0)
  const latestRecordRequestRef = useRef<ReturnType<
    typeof createWorkspaceHistoryRecordRequest
  > | null>(null)
  const listGenerationRef = useRef(0)
  const restoreGenerationRef = useRef(0)
  useEffect(() => () => { restoreGenerationRef.current += 1 }, [])
  const isOpenRef = useRef(isOpen)
  isOpenRef.current = isOpen
  currentWorkspaceRootRef.current = workspace.rootPath

  const loadVersion = useCallback((
    entryId: string,
    preferredFilePath?: string
  ): void => {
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
      const preferredPath = preferredFilePath && nextVersion
        ? nextVersion.entry.changes.find(
            (change) =>
              createWorkspacePathKey(change.path) ===
              createWorkspacePathKey(preferredFilePath)
          )?.path
        : null
      setSelectedFilePath(
        preferredPath ?? nextVersion?.entry.changes[0]?.path ?? null
      )
      setStage('idle')
      if (!nextVersion) setMessage('unavailable')
    }).catch((error: unknown) => {
      if (listGenerationRef.current !== generation) return
      setStage('idle')
      setMessage(error instanceof Error ? error.message : 'Version history failed')
    })
  }, [api, workspace.rootPath])

  const loadEntries = useCallback((
    reset = false,
    target: WorkspaceHistoryReviewTarget | null = null
  ): void => {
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
    void (async () => {
      const current = latestRecordRequestRef.current
      if (reset && current?.rootPath === rootPath) await api.record(current)
      return api.list(rootPath)
    })().then((nextEntries) => {
      if (
        listGenerationRef.current !== generation ||
        currentWorkspaceRootRef.current !== rootPath
      ) return
      setEntries(nextEntries)
      const nextSelectedId = target
        ? nextEntries.some((entry) => entry.id === target.entryId)
          ? target.entryId
          : null
        : nextEntries.some((entry) => entry.id === selectedEntryId)
          ? selectedEntryId
          : nextEntries[0]?.id ?? null
      setSelectedEntryId(nextSelectedId)
      setStage('idle')
      if (nextSelectedId) loadVersion(nextSelectedId, target?.filePath)
      else {
        setVersion(null)
        setSelectedFilePath(null)
        if (target) setMessage('unavailable')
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
      if (available) {
        setHistoryView('edits')
        setGitCommit(null)
        setGitParagraph(null)
        setIsOpen(true)
      }
    })
  }, [api, available])

  useEffect(() => {
    if (!available && historyView !== 'git') setIsOpen(false)
  }, [available, historyView])

  useEffect(() => {
    const gitRequest = openRequest.view === 'git' && Boolean(git?.history)
    if (
      openRequest.id <= previousOpenRequestIdRef.current ||
      (!available && !gitRequest)
    ) return
    previousOpenRequestIdRef.current = openRequest.id
    setHistoryView(gitRequest ? 'git' : 'edits')
    setGitCommit(openRequest.gitCommit ?? null)
    setGitParagraph(openRequest.gitParagraph ?? null)
    pendingOpenTargetRef.current = openRequest.target
    if (isOpenRef.current) {
      pendingOpenTargetRef.current = null
      loadEntries(true, openRequest.target)
    } else {
      setIsOpen(true)
    }
  }, [available, git?.history, loadEntries, openRequest.id])

  useEffect(() => {
    if (!isOpen) return
    const target = pendingOpenTargetRef.current
    pendingOpenTargetRef.current = null
    loadEntries(true, target)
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
    version: isOpen && historyView === 'edits' ? version : null,
    filePath: selectedFilePath
  })

  const closeHistory = useCallback(() => {
    listGenerationRef.current += 1
    restoreGenerationRef.current += 1
    setIsOpen(false)
  }, [])
  useOwnedViewState('history', api ? (isOpen ? historyView : 'closed') : null, api ? (value) => {
    if (value === 'closed') { closeHistory(); return }
    if (value === 'edits' && !available) throw new Error('Edit history is unavailable for this workspace')
    if (value === 'git' && !git?.history) throw new Error('Git history is unavailable for this workspace')
    if (!isOpen || historyView !== value) {
      setGitCommit(null)
      setGitParagraph(null)
    }
    setHistoryView(value)
    setIsOpen(true)
  } : undefined)

  if (!api || !isOpen) return null

  const restore = (): void => {
    if (!version || stage !== 'idle') return
    if (!canRestore || repository.hasActiveComposition()) {
      setMessage('busy')
      return
    }
    const snapshot = repository.getSnapshot()
    const plan = createWorkspaceHistoryRestorePlan({
      snapshot,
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
    if (snapshot.mainFilePath === null) { setMessage('checkpoint-unavailable'); return }
    setStage('restoring')
    const generation = ++restoreGenerationRef.current
    const rootPath = workspace.rootPath
    const current = () => restoreGenerationRef.current === generation &&
      currentWorkspaceRootRef.current === rootPath && isOpenRef.current
    void api.record({ rootPath, mainFilePath: snapshot.mainFilePath,
      sourceRevision: snapshot.sourceRevision, mode: 'checkpoint',
      files: Object.fromEntries([...snapshot.files].map(([path, file]) => [path, file.text.getText()]))
    }).then((checkpoint) => {
      if (!current()) return
      if (!checkpoint) { setMessage('checkpoint-unavailable'); return }
      const result = repository.applyWorkspaceTextEdit(plan.command)
      if (result.status === 'stale' || result.status === 'invalid') {
        setMessage(result.status === 'invalid' ? result.reason : 'Version became stale')
        return
      }
      onRestoreApplied()
      setMessage('restored')
    }).catch((error) => {
      if (current()) setMessage(error instanceof Error ? error.message : String(error))
    }).finally(() => { if (current()) setStage('idle') })
  }

  return (
    <WorkspaceHistoryModal
      git={git} historyView={historyView} onHistoryViewChange={setHistoryView}
      initialGitCommit={gitCommit} initialGitParagraph={gitParagraph}
      editsAvailable={available}
      gitRootPath={gitRootPath}
      storage={api.storage}
      workspace={workspace}
      documentIntelligence={documentIntelligence}
      workspaceRootPath={workspace.rootPath}
      entries={entries}
      version={version}
      selectedEntryId={selectedEntryId}
      selectedFilePath={selectedFilePath}
      diffView={diffView}
      visualDiffState={visualDiffState}
      stage={stage}
      message={message}
      onClose={closeHistory}
      onSelectEntry={loadVersion}
      onSelectFile={(filePath) => {
        setSelectedFilePath(filePath)
        setDiffView('visual')
      }}
      onSelectDiffView={setDiffView}
      onRestore={restore}
      onRetry={() => loadEntries(true)}
    />
  )
}
