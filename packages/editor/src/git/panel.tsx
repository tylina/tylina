import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import IconCheck from '@tabler/icons-react/dist/esm/icons/IconCheck.mjs'
import IconHistory from '@tabler/icons-react/dist/esm/icons/IconHistory.mjs'
import IconUser from '@tabler/icons-react/dist/esm/icons/IconUser.mjs'
import IconChevronRight from '@tabler/icons-react/dist/esm/icons/IconChevronRight.mjs'
import IconBrandGithub from '@tabler/icons-react/dist/esm/icons/IconBrandGithub.mjs'
import type {
  WorkspaceGitApi,
  WorkspaceGitChange,
  WorkspaceGitDiff,
  WorkspaceGitStatus
} from '@tylina/editor-host/workspace-git'
import type { WorkspaceState } from '@tylina/document-intelligence'
import type { SourceRange } from '@tylina/document-intelligence'
import { useGitHistoryNavigation } from '../history/navigation'
import type { WorkspaceHistoryVisualDiffProvider } from '../history/visual-diff'
import { useGitLocale } from './locale'
import { useGitPanel } from './use-panel'
import { GitChanges } from './changes'
import { GitCommitMessage } from './commit-message'
import { GitDiff } from './diff'
import { GitAccount } from './account'
import { GitSync } from './sync'
import {
  prepareGitParagraphHistoryAnchor,
  type GitParagraphAnchorResult,
  type GitParagraphHistoryProvider
} from './paragraph-history'
import './style.css'
import './history.css'

export function GitPanel({
  api,
  rootPath,
  workspace,
  documentIntelligence,
  selectedSourceRange,
  prepareMutation,
  headerActions
}: {
  api: WorkspaceGitApi; rootPath: string; prepareMutation(rootPath: string): Promise<boolean>
  workspace?: WorkspaceState
  documentIntelligence?: WorkspaceHistoryVisualDiffProvider & Partial<GitParagraphHistoryProvider>
  selectedSourceRange?: SourceRange | null
  headerActions: HTMLElement | null
}) {
  const t = useGitLocale(), { status, busy, error, cancellable, run, refresh } = useGitPanel(api, rootPath)
  const openHistory = useGitHistoryNavigation()
  const messageKey = `tylina:git-message:${rootPath}`
  const [message, updateMessage] = useState(() => { try { return sessionStorage.getItem(messageKey) ?? '' } catch { return '' } })
  const setMessage = (value: string) => { updateMessage(value); try { sessionStorage.setItem(messageKey, value) } catch { /* Keep the draft in memory. */ } }
  const [author, setAuthor] = useState(() => api.localNative ? { name: '', email: '' } : api.author() ?? { name: '', email: '' })
  const [editingAuthor, setEditingAuthor] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)
  const [diff, setDiff] = useState<{ value: WorkspaceGitDiff; area: 'staged' | 'unstaged'; returnFocus: HTMLElement | null } | null>(null)
  const panel = useRef<HTMLDivElement>(null)
  const pendingFocus = useRef<{ element: HTMLElement | null; revision: number; path?: string } | null>(null)
  useEffect(() => {
    if (!status || editingAuthor) return
    const configured = api.author()
    if (!configured) return
    setAuthor((current) => current.name.trim() || current.email.trim() ? current : configured)
  }, [api, status, editingAuthor])
  useLayoutEffect(() => {
    const pending = pendingFocus.current
    if (!pending || !status || status.revision === pending.revision) return
    pendingFocus.current = null
    if (pending.element?.isConnected || document.activeElement !== document.body) return
    const row = Array.from(panel.current?.querySelectorAll<HTMLElement>('[data-git-path]') ?? []).find((row) => row.dataset.gitPath === pending.path)
    ;(row?.querySelector<HTMLButtonElement>('.gitFileAction') ?? panel.current?.querySelector<HTMLButtonElement>('.gitGroupToggle'))?.focus()
  }, [status])
  const account = api.account?.current()
  const prepareStatus = async (): Promise<WorkspaceGitStatus> => {
    if (!status) throw new Error(t.gitChanged)
    if (!api.localNative) return status
    if (!await prepareMutation(rootPath)) throw new Error(t.gitSaveBlocked)
    return api.status(rootPath)
  }
  const latestChanges = (
    current: WorkspaceGitStatus,
    area: 'staged' | 'unstaged',
    selected: WorkspaceGitChange[]
  ): WorkspaceGitChange[] => selected.map((change) => {
    const latest = current[area].find((candidate) => candidate.path === change.path)
    if (!latest) throw new Error(t.gitChanged)
    return latest
  })
  const compare = (change: WorkspaceGitChange, area: 'staged' | 'unstaged') => {
    const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    void run(async () => {
      const current = await prepareStatus()
      const [latest] = latestChanges(current, area, [change])
      const value = await api.diff({ rootPath, change: latest!, area })
      setDiff({ value, area, returnFocus })
    })
  }
  const commit = () => {
    if (!status || !message.trim() || !status.staged.length || busy) return
    if (!author.name.trim() || !author.email.trim()) { setEditingAuthor(true); return }
    void run(async () => {
      const current = await prepareStatus()
      await api.commit({ rootPath, revision: current.revision, author, message })
    }).then((done) => {
      if (done) { setMessage(''); setEditingAuthor(false); panel.current?.querySelector('textarea')?.focus() }
    })
  }
  const paragraphHistoryCapable = Boolean(
    api.history && openHistory && workspace && documentIntelligence?.inspectDocumentContext
  )
  const openParagraphHistory = paragraphHistoryCapable ? () => {
    void run(async () => {
      if (!status || !workspace || !selectedSourceRange ||
          !documentIntelligence?.inspectDocumentContext) {
        throw new Error(t.paragraphHistoryNoSelection)
      }
      const current = await prepareStatus()
      const result = await prepareGitParagraphHistoryAnchor({
        api,
        provider: documentIntelligence as WorkspaceHistoryVisualDiffProvider & GitParagraphHistoryProvider,
        status: current,
        workspace,
        selection: selectedSourceRange
      })
      if (result.status === 'unavailable') throw new Error(paragraphAnchorError(result, t))
      openHistory!(rootPath, undefined, result.anchor)
    })
  } : undefined
  return <div className="gitPanel" ref={panel} aria-busy={busy}>
    <GitSync api={api} status={status} workspace={workspace} documentIntelligence={documentIntelligence}
      busy={busy} run={run} refresh={refresh} connect={() => setAccountOpen(true)}
      prepareMutation={prepareMutation}
      headerActions={headerActions}
      onParagraphHistory={openParagraphHistory}
      paragraphHistoryEnabled={Boolean(selectedSourceRange && status?.head)}
      paragraphHistoryHint={!selectedSourceRange
        ? t.paragraphHistoryNoSelection
        : !status?.head
          ? t.paragraphHistoryNoCommit
          : t.paragraphHistoryHint}
      onHistory={api.history && openHistory ? () => openHistory(rootPath) : undefined} />
    {error ? <p className="gitError" role="alert">{error}</p> : null}
    {busy ? <div className="gitOperation" role="status"><span aria-hidden="true" className="gitProgress" />
      {cancellable ? <button type="button" onClick={() => api.cancel()}>{t.cancel}</button> : null}
    </div> : null}
    {!status ? <p className="gitHint">{t.loading}</p> : status.availability === 'workspace-required'
      ? <p className="gitInitializeHint">{t.workspaceRequiredHint}</p>
      : !status.repository ? <div className="gitInitialize"><p>{api.localNative ? t.initializeNativeHint : t.initializeHint}</p>
      <button type="button" disabled={busy} onClick={() => void run(() => api.initialize(rootPath))}>{t.initialize}</button></div> : <>
      <form className="gitCommit" onSubmit={(event) => { event.preventDefault(); commit() }}>
        <GitCommitMessage label={t.message} value={message} onChange={setMessage} onCommit={commit} />
        {editingAuthor ? <fieldset><legend>{t.author}</legend>
          <label>{t.name}<input autoFocus aria-label={t.name} autoComplete="name" value={author.name} onChange={(event) => setAuthor({ ...author, name: event.currentTarget.value })} /></label>
          <label>{t.email}<input aria-label={t.email} autoComplete="email" type="email" value={author.email} onChange={(event) => setAuthor({ ...author, email: event.currentTarget.value })} /></label>
        </fieldset> : null}
        <div className="gitCommitActions"><button className="gitCommitButton" type="submit" aria-label={t.commit} title={status.remoteCapabilities?.push === false ? t.localCommitHint : api.localNative ? t.localNativeCommitHint : t.commitHint}
          disabled={busy || !message.trim() || !status.staged.length}><IconCheck size={14} />{t.commitShort}</button>
          <button type="button" className="gitAuthor" aria-label={t.editAuthor} title={`${t.editAuthor}${author.name ? ` · ${author.name}` : ''}`}
            aria-expanded={editingAuthor} onClick={() => setEditingAuthor(!editingAuthor)}><IconUser size={15} /></button></div>
      </form>
      {(['staged', 'unstaged'] as const).map((area) => <GitChanges key={area} area={area} changes={status[area]} busy={busy}
        onCompare={(change) => compare(change, area)} onStage={(changes) => {
          const element = document.activeElement instanceof HTMLElement ? document.activeElement : null
          void run(async () => {
            const current = await prepareStatus()
            const latest = latestChanges(current, area, changes)
            pendingFocus.current = { element, revision: current.revision, path: changes[0]?.path }
            await (area === 'staged'
              ? api.unstage({ rootPath, revision: current.revision, paths: latest.map((change) => change.path) })
              : api.stage({ rootPath, revision: current.revision, changes: latest }))
          })
        }} />)}
      {!status.staged.length && !status.unstaged.length ? <div className="gitClean"><IconCheck size={18} /><strong>{t.cleanTitle}</strong><p>{t.cleanHint}</p></div> : null}
      {status.commits.length ? <section className="gitLocalCommits" aria-label={t.pending}><header><span>{t.pending}</span><small>{status.commits.length}</small></header>
        <ol>{status.commits.map((commit) => <li key={commit.oid}><button type="button" disabled={!api.history || !openHistory} title={commit.message}
          onClick={() => openHistory?.(rootPath, commit.oid)}><IconHistory size={13} /><span>{commit.message.split('\n')[0]}</span><code>{commit.oid.slice(0, 7)}</code><IconChevronRight size={12} /></button></li>)}</ol></section> : null}
    </>}
    {status?.repoRootPath && status.repoRootPath !== status.rootPath ? <p className="gitRepositoryRoot" title={status.repoRootPath}>
      {t.repositoryRoot}: <code>{status.repoRootPath}</code>
    </p> : null}
    {status && api.account && status.remoteCapabilities?.account !== false ? <footer className="gitAccountEntry"><button type="button" disabled={busy} onClick={() => setAccountOpen(true)}
      title={account ? t.account : t.connect}><IconBrandGithub size={15} /><span>{account ? account.login : t.connect}</span><IconChevronRight size={12} /></button></footer> : null}
    {status?.remoteCapabilities?.push === false ? <p className="gitHint gitRemoteHint">{t.remoteReadOnly}</p> : null}
    {diff ? <GitDiff diff={diff.value} area={diff.area} returnFocus={diff.returnFocus} onClose={() => setDiff(null)} /> : null}
    {accountOpen ? <GitAccount api={api} onClose={() => setAccountOpen(false)} onConnected={() => { setAuthor(api.author() ?? author); refresh() }} /> : null}
  </div>
}

function paragraphAnchorError(
  result: Extract<GitParagraphAnchorResult, { status: 'unavailable' }>,
  t: ReturnType<typeof useGitLocale>
): string {
  if (result.reason === 'no-commit') return t.paragraphHistoryNoCommit
  if (result.reason === 'new-uncommitted') return t.paragraphHistoryNew
  if (result.reason === 'large-file') return t.paragraphHistoryLarge
  if (result.reason === 'history-changed') return t.paragraphHistoryChanged
  return t.paragraphHistoryNoSelection
}
