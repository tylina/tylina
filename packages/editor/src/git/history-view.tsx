import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import IconCode from '@tabler/icons-react/dist/esm/icons/IconCode.mjs'
import IconEye from '@tabler/icons-react/dist/esm/icons/IconEye.mjs'
import IconFileDescription from '@tabler/icons-react/dist/esm/icons/IconFileDescription.mjs'
import IconFocus2 from '@tabler/icons-react/dist/esm/icons/IconFocus2.mjs'
import IconGitCommit from '@tabler/icons-react/dist/esm/icons/IconGitCommit.mjs'
import IconPilcrow from '@tabler/icons-react/dist/esm/icons/IconPilcrow.mjs'
import IconRefresh from '@tabler/icons-react/dist/esm/icons/IconRefresh.mjs'
import IconSearch from '@tabler/icons-react/dist/esm/icons/IconSearch.mjs'
import type { WorkspaceState } from '@tylina/document-intelligence'
import type { WorkspaceGitHistoryApi } from '@tylina/editor-host/workspace-git'
import { useI18n } from '../app/locale'
import { translateVisualDiffUnavailableReason } from '../history/visual-diff-locale'
import type { WorkspaceHistoryVisualDiffProvider } from '../history/visual-diff'
import { WorkspaceHistoryVisualDiffView } from '../history/visual-diff-ui'
import { GitCommitHeader } from './commit-header'
import { GitDiffContent } from './diff'
import { GitFileLabel } from './file-label'
import { useGitLocale } from './locale'
import { useGitHistoryLocale } from './locale-history'
import { useGitHistory } from './use-history'
import {
  type GitParagraphHistoryAnchor,
  type GitParagraphHistoryProvider
} from './paragraph-history'
import { useGitParagraphHistory } from './use-paragraph-history'
import { useGitHistoryVisualDiff } from './use-visual-diff'
import './history.css'

export function GitHistoryView({
  api,
  rootPath,
  workspace,
  documentIntelligence,
  initialCommit,
  initialParagraph,
  hidden,
  onOpenGit
}: {
  onOpenGit?(): Promise<void>
  api: WorkspaceGitHistoryApi
  rootPath: string
  workspace: WorkspaceState
  documentIntelligence?: WorkspaceHistoryVisualDiffProvider & Partial<GitParagraphHistoryProvider>
  initialCommit?: string | null
  initialParagraph?: GitParagraphHistoryAnchor | null
  hidden?: boolean
}) {
  const t = useGitLocale()
  const historyText = useGitHistoryLocale()
  const { locale, t: translate } = useI18n()
  const model = useGitHistory(
    api,
    rootPath,
    initialCommit,
    initialParagraph?.path,
    !initialParagraph
  )
  const [query, setQuery] = useState('')
  const [diffView, setDiffView] = useState<'visual' | 'source'>('visual')
  const [visualRequestRevision, setVisualRequestRevision] = useState(0)
  const [showAllVisualPages, setShowAllVisualPages] = useState(false)
  const [opening, setOpening] = useState(false)
  const [navigationError, setNavigationError] = useState('')
  const listRef = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const list = listRef.current
    if (!list || hidden) return
    const reveal = () => list.querySelector('[aria-current="true"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(list)
    return () => observer.disconnect()
  }, [model.selected, model.commits.length, query, hidden])
  const paragraphHistory = useGitParagraphHistory({
    api,
    provider: documentIntelligence?.inspectDocumentContext
      ? documentIntelligence as WorkspaceHistoryVisualDiffProvider & GitParagraphHistoryProvider
      : undefined,
    rootPath,
    workspaceRootPath: workspace.rootPath,
    commits: model.commits,
    anchor: initialParagraph,
    enabled: !hidden
  })
  const visibleCommits = initialParagraph
    ? paragraphHistory.entries.map((entry) => entry.commit)
    : model.commits
  const matches = visibleCommits.filter((commit) =>
    `${commit.message}\n${commit.author.name}\n${commit.oid}`
      .toLocaleLowerCase(locale).includes(query.toLocaleLowerCase(locale)))
  const date = (timestamp: number) => new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium'
  }).format(new Date(timestamp * 1000))
  const detail = model.detail
  const visualDiff = useGitHistoryVisualDiff({
    api,
    provider: documentIntelligence,
    rootPath,
    workspace,
    detail,
    filePath: model.file,
    enabled: !hidden && diffView === 'visual',
    requestRevision: visualRequestRevision
  })
  const visualUnavailable = visualDiff.status === 'unavailable'
  const visualRetryable = visualUnavailable && visualDiff.reason === 'preview-unavailable'
  const activeDiffView = diffView === 'source' || visualUnavailable ? 'source' : 'visual'
  const visualUnavailableLabel = visualUnavailable
    ? translateVisualDiffUnavailableReason(visualDiff.reason, translate)
    : ''
  useEffect(() => {
    setDiffView('visual')
    setVisualRequestRevision(0)
    setShowAllVisualPages(false)
  }, [detail?.commit.oid, detail?.parent, model.file])
  useEffect(() => {
    if (!initialParagraph || paragraphHistory.entries.length === 0) return
    if (paragraphHistory.entries.some((entry) => entry.commit.oid === model.selected)) return
    model.select(paragraphHistory.entries[0]!.commit.oid)
  }, [initialParagraph, paragraphHistory.entries, model.selected])
  const empty = !model.loading && !model.listError && model.commits.length === 0
  const paragraphEntry = initialParagraph
    ? paragraphHistory.entries.find((entry) => entry.commit.oid === model.selected)
    : undefined
  const paragraphCanLoadMore = Boolean(initialParagraph && model.cursor &&
    paragraphHistory.status === 'ready' && !paragraphHistory.reachedCreation)
  const canLoadMore = initialParagraph ? paragraphCanLoadMore : Boolean(model.cursor)

  return <div className="gitHistory" role="tabpanel" aria-label={t.commitHistory} hidden={hidden}>
    <aside className="gitHistoryList" ref={listRef}>
      {initialParagraph ? <div className="gitParagraphHistoryIdentity">
        <IconPilcrow size={15} stroke={1.8} aria-hidden="true" />
        <span><strong>{t.paragraphHistory}</strong><small title={initialParagraph.path}>
          {initialParagraph.path}</small></span>
      </div> : null}
      <div className="gitHistorySearch"><label><IconSearch size={14} aria-hidden="true" /><input type="search" aria-label={t.findCommit}
        placeholder={t.findCommit} value={query} onChange={(event) => setQuery(event.currentTarget.value)} /></label>
        <button type="button" aria-label={t.refresh} title={t.refresh} disabled={model.loading} onClick={() => model.load()}><IconRefresh size={15} /></button></div>
      <ol>{matches.map((commit) => <li key={commit.oid}><button type="button" aria-current={model.selected === commit.oid ? 'true' : undefined}
        onClick={() => model.select(commit.oid)} title={commit.message}>
        <IconGitCommit size={16} stroke={1.7} aria-hidden="true" />
        <span><strong>{commit.message.split('\n')[0]}</strong><small><span>{commit.author.name}</span><time>{date(commit.timestamp)}</time></small>
          <span className="gitCommitIdentity"><code>{commit.oid.slice(0, 7)}</code>{commit.unpublished ? <small>{t.unpublished}</small> : null}</span></span>
      </button></li>)}</ol>
      {model.loading ? <p className="gitEmpty" role="status">{historyText.loadingHistory}</p> : empty ? <p className="gitEmpty">{historyText.emptyList}</p> : null}
      {initialParagraph && paragraphHistory.status === 'loading' ? <p className="gitEmpty" role="status">
        {t.tracingParagraphHistory.replace('{count}', String(paragraphHistory.processed))}</p> : null}
      {initialParagraph && paragraphHistory.status === 'ready' &&
      paragraphHistory.entries.length === 0 &&
      (paragraphHistory.reachedCreation || !model.cursor) ? <p className="gitEmpty">
        {t.noParagraphHistory}</p> : null}
      {initialParagraph && paragraphHistory.status === 'error' ? <p className="gitError" role="alert">
        {paragraphHistory.message}</p> : null}
      {!model.loading && visibleCommits.length > 0 && matches.length === 0 ? <div className="gitHistoryNoMatches" role="status"><p>{historyText.noMatches}</p><button type="button" onClick={() => setQuery('')}>{historyText.clearSearch}</button></div> : null}
      {model.listError ? <p className="gitError" role="alert">{model.listError}</p> : null}
      {canLoadMore ? <button className="gitHistoryMore" type="button" disabled={model.loading}
        onClick={() => model.load(model.cursor!)}>{t.moreHistory}</button> : null}
    </aside>
    <section className="gitHistoryDetail" aria-label={t.selectCommit}>
      {empty ? <div className="gitHistoryEmptyState">
        <IconGitCommit size={26} stroke={1.4} aria-hidden="true" />
        <h3>{historyText.emptyTitle}</h3><p>{historyText.emptyDescription}</p>
        {onOpenGit ? <button type="button" disabled={opening} onClick={() => {
          setOpening(true); setNavigationError('')
          void onOpenGit().catch(error => setNavigationError(error instanceof Error ? error.message : String(error)))
            .finally(() => setOpening(false))
        }}>{historyText.openGit}</button> : null}
        {navigationError ? <p className="gitError" role="alert">{navigationError}</p> : null}
      </div> : null}
      {model.reading ? <p className="gitEmpty" role="status">{t.loading}</p> : null}
      {detail ? <>
        <GitCommitHeader key={detail.commit.oid} detail={detail} parent={model.parent} onParentChange={model.setParent} onSelectCommit={model.select} />
        {paragraphEntry ? <div className="gitParagraphEvolution">
          <header><IconPilcrow size={14} stroke={1.8} aria-hidden="true" />
            <strong>{t.paragraphAtCommit}</strong>
            {initialParagraph?.includesUncommittedChanges ? <small>{t.alignedUncommitted}</small> : null}
          </header><div>
            <section data-side="before"><small>{t.before}</small>
              <pre>{paragraphEntry.beforeSource ?? t.absent}</pre></section>
            <section data-side="after"><small>{t.after}</small>
              <pre>{paragraphEntry.afterSource}</pre></section>
          </div>
        </div> : null}
        <div className="gitCommitFiles">
          <nav aria-label={t.filesChanged}><h4>{t.filesChanged}<small>{detail.changes.length}</small></h4><ul>{detail.changes.map((change) => <li key={change.path} data-kind={change.kind}>
            <button type="button" title={change.path} aria-label={`${t[change.kind]} ${change.path}`} aria-current={model.file === change.path ? 'true' : undefined}
              onClick={() => model.setFile(change.path)}><GitFileLabel path={change.path} /><span className="gitChangeKind">{change.kind === 'added' ? 'A' : change.kind === 'deleted' ? 'D' : 'M'}</span></button>
          </li>)}</ul>{!detail.changes.length ? <p className="gitEmpty">{t.noFileChanges}</p> : null}</nav>
          <div className="gitHistoryComparison">
            {model.file ? <div className="workspaceHistoryViewBar gitHistoryViewBar">
              <div className="workspaceHistoryViewSwitch" role="tablist" aria-label={translate('history.diffView')}>
                <button type="button" role="tab" aria-selected={activeDiffView === 'visual'}
                  data-active={activeDiffView === 'visual' ? 'true' : 'false'}
                  disabled={visualUnavailable && !visualRetryable}
                  title={visualUnavailableLabel || undefined} onClick={() => {
                    setDiffView('visual')
                    if (visualRetryable) setVisualRequestRevision((current) => current + 1)
                  }}>
                  <IconEye size={14} stroke={1.8} aria-hidden="true" />{translate('history.visualDiff')}
                </button>
                <button type="button" role="tab" aria-selected={activeDiffView === 'source'}
                  data-active={activeDiffView === 'source' ? 'true' : 'false'} onClick={() => setDiffView('source')}>
                  <IconCode size={14} stroke={1.8} aria-hidden="true" />{translate('history.sourceDiff')}
                </button>
              </div>
              {visualUnavailableLabel ? <span className="workspaceHistoryViewReason">{visualUnavailableLabel}</span> : null}
              {activeDiffView === 'visual' && visualDiff.status === 'available' ? <button
                className="workspaceHistoryDiffExtent" type="button" aria-pressed={showAllVisualPages}
                onClick={() => setShowAllVisualPages((current) => !current)}>
                {showAllVisualPages ? <IconFocus2 size={14} stroke={1.8} aria-hidden="true" />
                  : <IconFileDescription size={14} stroke={1.8} aria-hidden="true" />}
                {translate(showAllVisualPages ? 'history.showChangedPages' : 'history.showAllPages')}
              </button> : null}
            </div> : null}
            {model.file && activeDiffView === 'visual' ? visualDiff.status === 'available'
              ? <WorkspaceHistoryVisualDiffView diff={visualDiff.diff} showAllPages={showAllVisualPages} />
              : <div className="workspaceHistoryVisualLoading" role="status"><span /><p>{translate('history.visualLoading')}</p></div>
              : model.diff?.path === model.file && model.diff
                ? <GitDiffContent diff={model.diff} />
                : <p className="gitEmpty">{model.file ? t.loading : t.selectFile}</p>}
          </div>
        </div>
      </> : !empty && !model.reading && !model.detailError ? <p className="gitEmpty">{t.selectCommit}</p> : null}
      {model.detailError ? <p className="gitError" role="alert">{model.detailError}</p> : null}
    </section>
  </div>
}
