import { useLayoutEffect, useRef, useState } from 'react'
import IconGitCommit from '@tabler/icons-react/dist/esm/icons/IconGitCommit.mjs'
import IconRefresh from '@tabler/icons-react/dist/esm/icons/IconRefresh.mjs'
import IconSearch from '@tabler/icons-react/dist/esm/icons/IconSearch.mjs'
import type { WorkspaceGitHistoryApi } from '@tylina/editor-host/workspace-git'
import { useI18n } from '../app/locale'
import { useGitLocale } from './locale'
import { useGitHistoryLocale } from './locale-history'
import { useGitHistory } from './use-history'
import { GitDiffContent } from './diff'
import { GitFileLabel } from './file-label'
import { GitCommitHeader } from './commit-header'
import './history.css'

export function GitHistoryView({ api, rootPath, initialCommit, hidden, onOpenGit }: { onOpenGit?(): Promise<void>; api: WorkspaceGitHistoryApi; rootPath: string; initialCommit?: string | null; hidden?: boolean }) {
  const t = useGitLocale(), { locale } = useI18n(), model = useGitHistory(api, rootPath, initialCommit)
  const historyText = useGitHistoryLocale()
  const [query, setQuery] = useState('')
  const [opening, setOpening] = useState(false)
  const [navigationError, setNavigationError] = useState('')
  const listRef = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const list = listRef.current
    if (!list || hidden) return
    const reveal = () => list.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(list)
    return () => observer.disconnect()
  }, [model.selected, model.commits.length, query, hidden])
  const matches = model.commits.filter((commit) => `${commit.message}\n${commit.author.name}\n${commit.oid}`.toLocaleLowerCase(locale).includes(query.toLocaleLowerCase(locale)))
  const date = (timestamp: number) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(timestamp * 1000))
  const detail = model.detail
  const empty = !model.loading && !model.listError && model.commits.length === 0
  return <div className="gitHistory" role="tabpanel" aria-label={t.commitHistory} hidden={hidden}>
    <aside className="gitHistoryList" ref={listRef}>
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
      {!model.loading && model.commits.length > 0 && matches.length === 0 ? <div className="gitHistoryNoMatches" role="status"><p>{historyText.noMatches}</p><button type="button" onClick={() => setQuery('')}>{historyText.clearSearch}</button></div> : null}
      {model.listError ? <p className="gitError" role="alert">{model.listError}</p> : null}
      {model.cursor ? <button className="gitHistoryMore" type="button" disabled={model.loading} onClick={() => model.load(model.cursor!)}>{t.moreHistory}</button> : null}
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
        <div className="gitCommitFiles">
          <nav aria-label={t.filesChanged}><h4>{t.filesChanged}<small>{detail.changes.length}</small></h4><ul>{detail.changes.map((change) => <li key={change.path} data-kind={change.kind}>
            <button type="button" title={change.path} aria-label={`${t[change.kind]} ${change.path}`} aria-current={model.file === change.path ? 'true' : undefined}
              onClick={() => model.setFile(change.path)}><GitFileLabel path={change.path} /><span className="gitChangeKind">{change.kind === 'added' ? 'A' : change.kind === 'deleted' ? 'D' : 'M'}</span></button>
          </li>)}</ul>{!detail.changes.length ? <p className="gitEmpty">{t.noFileChanges}</p> : null}</nav>
          {model.diff?.path === model.file && model.diff ? <GitDiffContent diff={model.diff} /> : <p className="gitEmpty">{model.file ? t.loading : t.selectFile}</p>}
        </div>
      </> : !empty && !model.reading && !model.detailError ? <p className="gitEmpty">{t.selectCommit}</p> : null}
      {model.detailError ? <p className="gitError" role="alert">{model.detailError}</p> : null}
    </section>
  </div>
}
