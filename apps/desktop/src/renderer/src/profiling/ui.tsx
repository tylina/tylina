import { useEffect, useState } from 'react'
import type { JSX } from 'react'
import { IconActivity, IconRefresh, IconX } from '@tabler/icons-react'
import type { WorkspaceState } from '@tylina/document-intelligence'

import type { SourceEditorLanguageServiceSession } from '../source-editor/language-service/session'
import type { SourceEditorDocument } from '../source-editor/model'
import { summarizeProfilingReport, type ProfilingSummary } from './model'
import { useI18n } from '../app/locale'

export function ProfilingModal({
  isOpen,
  session,
  workspace,
  document,
  onClose
}: {
  isOpen: boolean
  session: SourceEditorLanguageServiceSession | null
  workspace: WorkspaceState
  document: SourceEditorDocument
  onClose: () => void
}): JSX.Element | null {
  const { t } = useI18n()
  const [runId, setRunId] = useState(0)
  const [summary, setSummary] = useState<ProfilingSummary | null>(null)
  const [elapsedMs, setElapsedMs] = useState(0)
  const [error, setError] = useState('')
  const [isRunning, setIsRunning] = useState(false)

  useEffect(() => {
    if (!isOpen) return
    if (!session) {
      setError(t('common.notReady'))
      setIsRunning(false)
      return
    }
    let cancelled = false
    const startedAt = performance.now()
    setIsRunning(true)
    setError('')
    setSummary(null)
    void session.executeSyncedCommand({
      workspace,
      document,
      command: 'tinymist.getDocumentTrace',
      args: [workspace.mainFilePath]
    }).then((report) => {
      if (cancelled) return
      setSummary(summarizeProfilingReport(report))
      setElapsedMs(performance.now() - startedAt)
      setIsRunning(false)
    }).catch((runError: unknown) => {
      if (cancelled) return
      setError(runError instanceof Error ? runError.message : 'Profiling failed')
      setElapsedMs(performance.now() - startedAt)
      setIsRunning(false)
    })
    return () => {
      cancelled = true
    }
  }, [isOpen, runId, session, workspace.rootPath, document.uri])

  if (!isOpen) return null

  return (
    <div className="editorToolOverlay" role="presentation" onMouseDown={onClose}>
      <section
        className="editorToolWindow profilingTool"
        role="dialog"
        aria-modal="true"
        aria-label={t('profiling.title')}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="editorToolHeader">
          <span><IconActivity size={18} stroke={1.7} aria-hidden="true" /></span>
          <div><h2>{t('profiling.title')}</h2><p>{workspace.mainFilePath}</p></div>
          <button type="button" aria-label={`${t('common.close')} ${t('profiling.title')}`} onClick={onClose}>
            <IconX size={17} stroke={1.8} />
          </button>
        </header>
        <div className="profilingBody">
          {isRunning ? <p className="editorToolState">{t('profiling.collecting')}</p> : null}
          {error ? <p className="editorToolState isError">{error}</p> : null}
          {summary ? (
            <div className="profilingMetrics">
              <div><strong>{elapsedMs.toFixed(0)} ms</strong><span>{t('profiling.collectionTime')}</span></div>
              <div><strong>{formatBytes(summary.traceBytes)}</strong><span>{t('profiling.traceData')}</span></div>
              <div><strong>{summary.diagnosticCount}</strong><span>{t('profiling.diagnostics')}</span></div>
              <div><strong>{formatBytes(summary.stderrBytes)}</strong><span>{t('profiling.compilerLog')}</span></div>
            </div>
          ) : null}
          <p className="profilingHelp">
            {t('profiling.help')}
          </p>
          <button
            className="editorToolPrimaryButton"
            type="button"
            disabled={isRunning || !session}
            onClick={() => setRunId((current) => current + 1)}
          >
            <IconRefresh size={14} stroke={1.8} /> {t('profiling.runAgain')}
          </button>
        </div>
      </section>
    </div>
  )
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}
