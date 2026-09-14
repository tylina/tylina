import { ViewControlContext } from '../document-tools/use-view-control'
import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { JSX } from 'react'
import IconClock from '@tabler/icons-react/dist/esm/icons/IconClock.mjs'
import IconCode from '@tabler/icons-react/dist/esm/icons/IconCode.mjs'
import IconEye from '@tabler/icons-react/dist/esm/icons/IconEye.mjs'
import IconFileDescription from '@tabler/icons-react/dist/esm/icons/IconFileDescription.mjs'
import IconFocus2 from '@tabler/icons-react/dist/esm/icons/IconFocus2.mjs'
import IconRefresh from '@tabler/icons-react/dist/esm/icons/IconRefresh.mjs'
import IconRestore from '@tabler/icons-react/dist/esm/icons/IconRestore.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'

import type {
  WorkspaceHistoryEntry,
  WorkspaceHistoryVersion
} from '@tylina/editor-host/workspace-history'
import type { WorkspaceState } from '@tylina/document-intelligence'
import type { WorkspaceGitApi } from '@tylina/editor-host/workspace-git'
import { GitHistoryView } from '../git/history-view'
import type { GitParagraphHistoryAnchor } from '../git/paragraph-history'
import { useGitLocale } from '../git/locale'
import { SourceDiffView } from '../versioning/source-diff-view'
import { createWorkspacePathRelative } from '@tylina/editor-host/workspace-path'
import { useI18n } from '../app/locale'
import { useDialogFocus } from '../app/use-dialog-focus'
import { createWorkspaceHistoryDiffLines } from './model'
import type { WorkspaceHistoryVisualDiffState } from './use-visual-diff'
import type { WorkspaceHistoryVisualDiffProvider } from './visual-diff'
import { WorkspaceHistoryVisualDiffView } from './visual-diff-ui'
import { translateVisualDiffUnavailableReason } from './visual-diff-locale'

export function WorkspaceHistoryModal({
  git, historyView = 'edits', onHistoryViewChange, initialGitCommit, initialGitParagraph,
  editsAvailable = true,
  storage, workspace, documentIntelligence,
  workspaceRootPath,
  gitRootPath = workspaceRootPath,
  entries,
  version,
  selectedEntryId,
  selectedFilePath,
  diffView,
  visualDiffState,
  stage,
  message,
  onClose,
  onSelectEntry,
  onSelectFile,
  onSelectDiffView,
  onRestore,
  onRetry
}: {
  git?: WorkspaceGitApi
  historyView?: 'edits' | 'git'
  onHistoryViewChange?(view: 'edits' | 'git'): void
  initialGitCommit?: string | null
  initialGitParagraph?: GitParagraphHistoryAnchor | null
  editsAvailable?: boolean
  storage?: 'browser' | 'session'
  workspace: WorkspaceState
  documentIntelligence?: WorkspaceHistoryVisualDiffProvider
  workspaceRootPath: string
  gitRootPath?: string
  entries: WorkspaceHistoryEntry[]
  version: WorkspaceHistoryVersion | null
  selectedEntryId: string | null
  selectedFilePath: string | null
  diffView: 'visual' | 'source'
  visualDiffState: WorkspaceHistoryVisualDiffState
  stage: 'idle' | 'loading' | 'restoring'
  message: string
  onClose(): void
  onSelectEntry(id: string): void
  onSelectFile(path: string): void
  onSelectDiffView(view: 'visual' | 'source'): void
  onRestore(): void
  onRetry(): void
}): JSX.Element {
  const { t, locale } = useI18n()
  const gitText = useGitLocale()
  const viewControl = useContext(ViewControlContext)
  const [showFullSource, setShowFullSource] = useState(false)
  const [showAllVisualPages, setShowAllVisualPages] = useState(false)
  const [visitedGit, setVisitedGit] = useState(historyView === 'git')
  useEffect(() => { if (historyView === 'git') setVisitedGit(true) }, [historyView])
  const dialog = useRef<HTMLElement>(null)
  useDialogFocus(true, dialog, onClose)
  useEffect(() => {
    setShowFullSource(false)
    setShowAllVisualPages(false)
  }, [selectedEntryId, selectedFilePath])

  const selectedChange = version?.entry.changes.find(
    (change) => change.path === selectedFilePath
  ) ?? null
  const previousText = selectedFilePath
    ? version?.previousFiles?.[selectedFilePath] ?? ''
    : ''
  const currentText = selectedFilePath ? version?.files[selectedFilePath] ?? '' : ''
  const visualDiffUnavailable = visualDiffState.status === 'unavailable'
  const activeDiffView =
    diffView === 'source' || visualDiffUnavailable ? 'source' : 'visual'
  const diffLines = useMemo(() => selectedChange && activeDiffView === 'source'
    ? createWorkspaceHistoryDiffLines(previousText, currentText, {
        fullFile: showFullSource
      })
    : [], [selectedChange, activeDiffView, previousText, currentText, showFullSource])
  const visualUnavailableLabel = visualDiffUnavailable
    ? translateVisualDiffUnavailableReason(visualDiffState.reason, t)
    : ''

  return (
    <div className="editorToolOverlay" role="presentation" onMouseDown={onClose}>
      <section
        className="editorToolWindow workspaceHistoryTool"
        role="dialog"
        aria-modal="true"
        aria-label={t('history.title')}
        ref={dialog}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="editorToolHeader workspaceHistoryHeader">
          <span><IconClock size={18} stroke={1.7} aria-hidden="true" /></span>
          <div><h2>{t('history.title')}</h2><p>{storage ? t(storage === 'session'
            ? 'history.sessionStorage' : 'history.browserStorage') : workspaceRootPath}</p></div>
          <div className="workspaceHistoryActions">
          {historyView === 'edits' ? <button type="button" aria-label={t('common.refresh')}
            title={t('common.refresh')} disabled={stage !== 'idle'} onClick={onRetry}>
            <IconRefresh size={17} stroke={1.8} />
          </button> : null}
          <button type="button" aria-label={t('common.close')} onClick={onClose}>
            <IconX size={17} stroke={1.8} />
          </button>
          </div>
        </header>
        {git?.history && onHistoryViewChange ? <div className="workspaceHistoryTabs" role="tablist" aria-label={gitText.historySource}>
          {(['edits', 'git'] as const).map((view) => <button key={view} type="button" role="tab"
            aria-selected={historyView === view} tabIndex={historyView === view ? 0 : -1}
            disabled={view === 'edits' && !editsAvailable}
            title={view === 'edits' && !editsAvailable ? gitText.editHistoryNeedsMain : undefined}
            onClick={() => onHistoryViewChange(view)}
            onKeyDown={(event) => {
              if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
              event.preventDefault()
              const next = !editsAvailable ? 'git' : event.key === 'Home' ? 'edits' : event.key === 'End' ? 'git' : view === 'edits' ? 'git' : 'edits'
              onHistoryViewChange(next)
              const tabs = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
              tabs?.[next === 'edits' ? 0 : 1]?.focus()
            }}>{view === 'edits' ? gitText.editHistory : gitText.commitHistory}</button>)}
        </div> : null}
        {(visitedGit || historyView === 'git') && git?.history ? <GitHistoryView key={gitRootPath}
          api={git.history} rootPath={gitRootPath} workspace={workspace}
          documentIntelligence={documentIntelligence}
          initialCommit={initialGitCommit} initialParagraph={initialGitParagraph}
          hidden={historyView !== 'git'}
          onOpenGit={viewControl ? async () => {
            await viewControl.set({ target: 'workspace', value: true }, undefined, gitRootPath)
            await viewControl.set({ target: 'sidebarTool', value: 'git' }, undefined, gitRootPath)
            onClose()
          } : undefined} /> : null}
        {historyView !== 'git' || !git?.history ? <>
        <div className="workspaceHistoryBody">
          <aside className="workspaceHistoryVersions">
            {entries.length === 0 && stage !== 'loading' && !message ? (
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
                  <div className="workspaceHistoryComparison">
                    <div className="workspaceHistoryViewBar">
                      <div
                        className="workspaceHistoryViewSwitch"
                        role="tablist"
                        aria-label={t('history.diffView')}
                      >
                        <button
                          type="button"
                          role="tab"
                          aria-selected={activeDiffView === 'visual'}
                          disabled={visualDiffUnavailable}
                          data-active={activeDiffView === 'visual' ? 'true' : 'false'}
                          title={visualUnavailableLabel || undefined}
                          onClick={(event) => {
                            event.stopPropagation()
                            onSelectDiffView('visual')
                          }}
                        >
                          <IconEye size={14} stroke={1.8} aria-hidden="true" />
                          {t('history.visualDiff')}
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={activeDiffView === 'source'}
                          data-active={activeDiffView === 'source' ? 'true' : 'false'}
                          onClick={(event) => {
                            event.stopPropagation()
                            onSelectDiffView('source')
                          }}
                        >
                          <IconCode size={14} stroke={1.8} aria-hidden="true" />
                          {t('history.sourceDiff')}
                        </button>
                      </div>
                      {visualUnavailableLabel ? (
                        <span className="workspaceHistoryViewReason">
                          {visualUnavailableLabel}
                        </span>
                      ) : null}
                      {selectedChange && activeDiffView === 'source' ? (
                        <button
                          className="workspaceHistoryDiffExtent"
                          type="button"
                          aria-pressed={showFullSource}
                          onClick={() => setShowFullSource((current) => !current)}
                        >
                          {showFullSource ? (
                            <IconFocus2 size={14} stroke={1.8} aria-hidden="true" />
                          ) : (
                            <IconFileDescription
                              size={14}
                              stroke={1.8}
                              aria-hidden="true"
                            />
                          )}
                          {t(showFullSource
                            ? 'history.showChanges'
                            : 'history.showFullFile')}
                        </button>
                      ) : selectedChange &&
                      activeDiffView === 'visual' &&
                      visualDiffState.status === 'available' ? (
                        <button
                          className="workspaceHistoryDiffExtent"
                          type="button"
                          aria-pressed={showAllVisualPages}
                          onClick={() => setShowAllVisualPages(
                            (current) => !current
                          )}
                        >
                          {showAllVisualPages ? (
                            <IconFocus2 size={14} stroke={1.8} aria-hidden="true" />
                          ) : (
                            <IconFileDescription
                              size={14}
                              stroke={1.8}
                              aria-hidden="true"
                            />
                          )}
                          {t(showAllVisualPages
                            ? 'history.showChangedPages'
                            : 'history.showAllPages')}
                        </button>
                      ) : null}
                    </div>
                    {selectedChange && activeDiffView === 'visual' ? (
                      visualDiffState.status === 'available' ? (
                        <WorkspaceHistoryVisualDiffView
                          diff={visualDiffState.diff}
                          showAllPages={showAllVisualPages}
                        />
                      ) : (
                        <div className="workspaceHistoryVisualLoading" role="status">
                          <span />
                          <p>{t('history.visualLoading')}</p>
                        </div>
                      )
                    ) : selectedChange ? (
                      <SourceDiffView lines={diffLines} />
                    ) : (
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
        </> : null}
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
  return createWorkspacePathRelative({ rootPath, path }) ?? path
}

function translateHistoryMessage(
  message: string,
  t: ReturnType<typeof useI18n>['t']
): string {
  if (message === 'restored') return t('history.restored')
  if (message === 'incompatible') return t('history.incompatible')
  if (message === 'busy') return t('history.busy')
  if (message === 'unavailable') return t('history.unavailable')
  if (message === 'checkpoint-unavailable') return t('history.checkpointUnavailable')
  return message
}
