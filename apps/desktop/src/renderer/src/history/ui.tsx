import { useEffect } from 'react'
import type { JSX } from 'react'
import { IconClock, IconRestore, IconX } from '@tabler/icons-react'

import type {
  WorkspaceHistoryEntry,
  WorkspaceHistoryVersion
} from '../../../shared/workspace-history'
import { useI18n } from '../app/locale'
import { createWorkspaceHistoryDiffLines } from './model'

export function WorkspaceHistoryModal({
  workspaceRootPath,
  entries,
  version,
  selectedEntryId,
  selectedFilePath,
  stage,
  message,
  onClose,
  onSelectEntry,
  onSelectFile,
  onRestore
}: {
  workspaceRootPath: string
  entries: WorkspaceHistoryEntry[]
  version: WorkspaceHistoryVersion | null
  selectedEntryId: string | null
  selectedFilePath: string | null
  stage: 'idle' | 'loading' | 'restoring'
  message: string
  onClose(): void
  onSelectEntry(id: string): void
  onSelectFile(path: string): void
  onRestore(): void
}): JSX.Element {
  const { t, locale } = useI18n()
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const selectedChange = version?.entry.changes.find(
    (change) => change.path === selectedFilePath
  ) ?? null
  const previousText = selectedFilePath
    ? version?.previousFiles?.[selectedFilePath] ?? ''
    : ''
  const currentText = selectedFilePath ? version?.files[selectedFilePath] ?? '' : ''
  const diffLines = selectedChange
    ? createWorkspaceHistoryDiffLines(previousText, currentText)
    : []

  return (
    <div className="editorToolOverlay" role="presentation" onMouseDown={onClose}>
      <section
        className="editorToolWindow workspaceHistoryTool"
        role="dialog"
        aria-modal="true"
        aria-label={t('history.title')}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="editorToolHeader workspaceHistoryHeader">
          <span><IconClock size={18} stroke={1.7} aria-hidden="true" /></span>
          <div><h2>{t('history.title')}</h2><p>{workspaceRootPath}</p></div>
          <button type="button" aria-label={t('common.close')} onClick={onClose}>
            <IconX size={17} stroke={1.8} />
          </button>
        </header>
        <div className="workspaceHistoryBody">
          <aside className="workspaceHistoryVersions">
            {entries.length === 0 && stage !== 'loading' ? (
              <p className="editorToolState">{t('history.empty')}</p>
            ) : entries.map((entry, index) => (
              <button
                key={entry.id}
                type="button"
                disabled={stage !== 'idle'}
                data-active={entry.id === selectedEntryId ? 'true' : 'false'}
                onClick={() => onSelectEntry(entry.id)}
              >
                <strong>{formatHistoryTimestamp(entry.updatedAt, locale)}</strong>
                <span>
                  {index === entries.length - 1
                    ? t('history.initial')
                    : t('history.filesChanged', { count: entry.changes.length })}
                </span>
              </button>
            ))}
          </aside>
          <section className="workspaceHistoryVersionDetail">
            {stage === 'loading' && !version ? (
              <p className="editorToolState">{t('history.loading')}</p>
            ) : version ? (
              <>
                <div className="workspaceHistoryVersionToolbar">
                  <div>
                    <strong>{formatHistoryTimestamp(version.entry.updatedAt, locale)}</strong>
                    <span>{t('history.filesChanged', { count: version.entry.changes.length })}</span>
                  </div>
                  <button
                    className="editorToolPrimaryButton"
                    type="button"
                    disabled={stage !== 'idle'}
                    onClick={onRestore}
                  >
                    <IconRestore size={14} stroke={1.8} /> {t('history.restore')}
                  </button>
                </div>
                {message ? <p className="workspaceHistoryMessage">{translateHistoryMessage(message, t)}</p> : null}
                <div className="workspaceHistoryChanges">
                  <nav aria-label={t('history.filesChanged', { count: version.entry.changes.length })}>
                    {version.entry.changes.map((change) => (
                      <button
                        key={change.path}
                        type="button"
                        data-active={change.path === selectedFilePath ? 'true' : 'false'}
                        onClick={() => onSelectFile(change.path)}
                      >
                        <span>{relativeHistoryPath(workspaceRootPath, change.path)}</span>
                        <small><b>+{change.addedLines}</b> <i>−{change.removedLines}</i></small>
                      </button>
                    ))}
                  </nav>
                  <div className="workspaceHistoryDiff">
                    {selectedChange ? diffLines.map((line, index) => (
                      <div key={`${line.kind}-${index}`} data-kind={line.kind}>
                        <span>{line.previousLine ?? ''}</span>
                        <span>{line.currentLine ?? ''}</span>
                        <b>{line.kind === 'added' ? '+' : line.kind === 'removed' ? '−' : ' '}</b>
                        <code>{line.text || ' '}</code>
                      </div>
                    )) : (
                      <p className="editorToolState">{t('history.selectFile')}</p>
                    )}
                  </div>
                </div>
              </>
            ) : message ? (
              <p className="editorToolState isError">
                {translateHistoryMessage(message, t)}
              </p>
            ) : null}
          </section>
        </div>
      </section>
    </div>
  )
}

function formatHistoryTimestamp(timestamp: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(new Date(timestamp))
}

function relativeHistoryPath(rootPath: string, path: string): string {
  const normalizedRoot = rootPath.replace(/\\/gu, '/').replace(/\/+$/u, '')
  const normalizedPath = path.replace(/\\/gu, '/')
  return normalizedPath.startsWith(`${normalizedRoot}/`)
    ? normalizedPath.slice(normalizedRoot.length + 1)
    : normalizedPath
}

function translateHistoryMessage(
  message: string,
  t: ReturnType<typeof useI18n>['t']
): string {
  if (message === 'restored') return t('history.restored')
  if (message === 'incompatible') return t('history.incompatible')
  if (message === 'busy') return t('history.busy')
  if (message === 'unavailable') return t('history.unavailable')
  return message
}
