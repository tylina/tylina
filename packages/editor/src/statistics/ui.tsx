import { useEffect, useState } from 'react'
import type { JSX } from 'react'
import IconChartBar from '@tabler/icons-react/dist/esm/icons/IconChartBar.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import type { WorkspaceState } from '@tylina/document-intelligence'

import type { SourceEditorLanguageServiceSession } from '../source-editor/language-service/session'
import type { TinymistCompileStatus } from '../source-editor/language-service/compile-status'
import type { SourceEditorDocument } from '../source-editor/model'
import {
  createDocumentStatistics,
  formatSessionDuration
} from './model'
import { useI18n } from '../app/locale'

export function DocumentStatisticsModal({
  isOpen,
  session,
  workspace,
  document,
  source,
  compileStatus,
  sessionStartedAt,
  onClose
}: {
  isOpen: boolean
  session: SourceEditorLanguageServiceSession | null
  workspace: WorkspaceState
  document: SourceEditorDocument
  source: string
  compileStatus: TinymistCompileStatus | null
  sessionStartedAt: number
  onClose: () => void
}): JSX.Element | null {
  const { t } = useI18n()
  const [now, setNow] = useState(Date.now)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!isOpen) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return
    if (!session) {
      setError(t('common.notReady'))
      return
    }
    let cancelled = false
    setError('')
    void session.syncDocument({ workspace, document }).catch((syncError: unknown) => {
      if (!cancelled) {
        setError(syncError instanceof Error ? syncError.message : t('statistics.unavailable'))
      }
    })
    return () => {
      cancelled = true
    }
  }, [document.text, document.uri, isOpen, session, t, workspace])

  if (!isOpen) return null

  const statistics = compileStatus
    ? createDocumentStatistics({
        source,
        compileStatus,
        sessionStartedAt,
        now
      })
    : null

  return (
    <div className="editorToolOverlay" role="presentation" onMouseDown={onClose}>
      <section
        className="editorToolWindow statisticsTool"
        role="dialog"
        aria-modal="true"
        aria-label={t('statistics.title')}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="editorToolHeader">
          <span><IconChartBar size={18} stroke={1.7} aria-hidden="true" /></span>
          <div><h2>{t('statistics.title')}</h2><p>{workspace.mainFilePath}</p></div>
          <button type="button" aria-label={t('common.close')} onClick={onClose}>
            <IconX size={17} stroke={1.8} />
          </button>
        </header>
        <div className="statisticsBody">
          {error ? (
            <p className="editorToolState isError">{error}</p>
          ) : statistics ? (
            <dl className="statisticsGrid">
              <StatisticsValue label={t('statistics.session')} value={formatSessionDuration(statistics.sessionDurationMs)} />
              <StatisticsValue label={t('statistics.pages')} value={statistics.pages} />
              <StatisticsValue label={t('statistics.sourceLines')} value={statistics.sourceLines} />
              <StatisticsValue label={t('statistics.words')} value={statistics.words} />
              <StatisticsValue label={t('statistics.characters')} value={statistics.characters} />
              <StatisticsValue label={t('statistics.cjkCharacters')} value={statistics.cjkCharacters} />
            </dl>
          ) : (
            <p className="editorToolState">{t('statistics.collecting')}</p>
          )}
        </div>
      </section>
    </div>
  )
}

function StatisticsValue({
  label,
  value
}: {
  label: string
  value: string | number
}): JSX.Element {
  return <div><dt>{label}</dt><dd>{value}</dd></div>
}
