import { useState } from 'react'
import IconRefresh from '@tabler/icons-react/dist/esm/icons/IconRefresh.mjs'
import IconGitBranch from '@tabler/icons-react/dist/esm/icons/IconGitBranch.mjs'
import IconPlus from '@tabler/icons-react/dist/esm/icons/IconPlus.mjs'
import IconMinus from '@tabler/icons-react/dist/esm/icons/IconMinus.mjs'
import IconArrowUp from '@tabler/icons-react/dist/esm/icons/IconArrowUp.mjs'
import IconBrandGithub from '@tabler/icons-react/dist/esm/icons/IconBrandGithub.mjs'
import type { WorkspaceGitApi, WorkspaceGitChange, WorkspaceGitDiff } from '@tylina/editor-host/workspace-git'
import { useGitLocale } from './locale'
import { useGitPanel } from './use-panel'
import { GitDiff } from './diff'
import { GitAccount } from './account'
import './style.css'

export function GitPanel({ api, rootPath }: { api: WorkspaceGitApi; rootPath: string }) {
  const t = useGitLocale(), model = useGitPanel(api, rootPath)
  const { status, busy, error, run, refresh } = model
  const messageKey = `tylina:git-message:${rootPath}`
  const [message, updateMessage] = useState(() => { try { return sessionStorage.getItem(messageKey) ?? '' } catch { return '' } })
  const setMessage = (value: string) => { updateMessage(value); try { sessionStorage.setItem(messageKey, value) } catch { /* Keep the draft in memory. */ } }
  const [author, setAuthor] = useState(() => api.author() ?? { name: '', email: '' })
  const [editingAuthor, setEditingAuthor] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)
  const [diff, setDiff] = useState<{ value: WorkspaceGitDiff; area: 'staged' | 'unstaged'; returnFocus: HTMLElement | null } | null>(null)
  const account = api.account?.current()
  const compare = (change: WorkspaceGitChange, area: 'staged' | 'unstaged') => {
    const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    void run(async () => { const value = await api.diff({ rootPath, change, area }); setDiff({ value, area, returnFocus }) })
  }
  const commit = () => {
    if (!status || !message.trim()) return
    if (!author.name.trim() || !author.email.trim()) { setEditingAuthor(true); return }
    void run(() => api.commit({ rootPath, revision: status.revision, author, message })).then((done) => { if (done) { setMessage(''); setEditingAuthor(false) } })
  }
  return <div className="gitPanel" aria-busy={busy}>
    <div className="gitRepository"><IconGitBranch size={15} /><span title={status?.remote ?? ''}>{status?.branch ?? t.local}</span>
      <button type="button" aria-label={t.refresh} title={t.refresh} onClick={refresh} disabled={busy}><IconRefresh size={15} /></button></div>
    {error ? <p className="gitError" role="alert">{error}</p> : null}
    {busy ? <div className="gitOperation" role="status"><span aria-hidden="true" className="gitProgress" /><button type="button" onClick={() => api.cancel()}>{t.cancel}</button></div> : null}
    {!status ? <p className="gitHint">{t.loading}</p> : !status.repository ? <div className="gitInitialize"><p>{t.initializeHint}</p>
      <button type="button" disabled={busy} onClick={() => void run(() => api.initialize(rootPath))}>{t.initialize}</button></div> : <>
      <form className="gitCommit" onSubmit={(event) => { event.preventDefault(); commit() }}>
        <textarea aria-label={t.message} placeholder={t.message} value={message} rows={3} disabled={busy} maxLength={65536} onChange={(event) => setMessage(event.currentTarget.value)}
          onKeyDown={(event) => { if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); commit() } }} />
        {editingAuthor ? <fieldset><legend>{t.author}</legend>
          <label>{t.name}<input autoFocus aria-label={t.name} autoComplete="name" value={author.name} onChange={(event) => setAuthor({ ...author, name: event.currentTarget.value })} /></label>
          <label>{t.email}<input aria-label={t.email} autoComplete="email" type="email" value={author.email} onChange={(event) => setAuthor({ ...author, email: event.currentTarget.value })} /></label>
        </fieldset> : <button type="button" className="gitAuthor" onClick={() => setEditingAuthor(true)}>{author.name || t.author}</button>}
        <button className="gitCommitButton" type="submit" disabled={busy || !message.trim() || !status.staged.length}>{t.commit}</button>
        <p className="gitHint">{t.commitHint}</p>
      </form>
      {(['staged', 'unstaged'] as const).map((area) => <section className="gitChangeGroup" key={area} aria-label={t[area]}>
        <header><span>{t[area]}</span><small>{status[area].length}</small><button type="button" disabled={busy || !status[area].length}
          aria-label={area === 'staged' ? t.unstageAll : t.stageAll} title={area === 'staged' ? t.unstageAll : t.stageAll}
          onClick={() => void run(() => area === 'staged' ? api.unstage({ rootPath, revision: status.revision, paths: status.staged.map((change) => change.path) })
            : api.stage({ rootPath, revision: status.revision, changes: status.unstaged }))}>
          {area === 'staged' ? <IconMinus size={14} /> : <IconPlus size={14} />}</button></header>
        {status[area].length ? <ul>{status[area].map((change) => <li key={change.path} data-kind={change.kind}>
          <button type="button" className="gitFile" title={`${change.path} · ${t[change.kind]}`} disabled={busy} onClick={() => compare(change, area)}>
            <span className="gitChangeKind" aria-label={t[change.kind]}>{change.kind === 'added' ? 'A' : change.kind === 'deleted' ? 'D' : 'M'}</span><span>{change.path}</span></button>
          <button type="button" className="gitFileAction" disabled={busy} aria-label={`${area === 'staged' ? t.unstage : t.stage} ${change.path}`}
            onClick={() => void run(() => area === 'staged' ? api.unstage({ rootPath, revision: status.revision, paths: [change.path] })
              : api.stage({ rootPath, revision: status.revision, changes: [change] }))}>{area === 'staged' ? <IconMinus size={14} /> : <IconPlus size={14} />}</button>
        </li>)}</ul> : <p className="gitEmpty">{t.clean}</p>}
      </section>)}
      {status.commits.length ? <section className="gitLocalCommits" aria-label={t.pending}><header><span>{t.pending}</span><small>{status.commits.length}</small>
        {status.remote && api.push ? <button type="button" disabled={busy} onClick={() => { if (!account && api.account) setAccountOpen(true); else void run(() => api.push!(rootPath)) }}><IconArrowUp size={14} />{t.push}</button> : null}</header>
        <ol>{status.commits.map((commit) => <li key={commit.oid} title={commit.message}><code>{commit.oid.slice(0, 7)}</code><span>{commit.message.split('\n')[0]}</span></li>)}</ol></section> : null}
    </>}
    {api.account ? <footer className="gitAccountEntry"><button type="button" disabled={busy} onClick={() => account ? api.account!.disconnect() : setAccountOpen(true)}
      title={account ? t.disconnect : t.connect}><IconBrandGithub size={15} /><span>{account ? `${account.login} · ${t.disconnect}` : t.connect}</span></button></footer> : null}
    {diff ? <GitDiff diff={diff.value} area={diff.area} returnFocus={diff.returnFocus} onClose={() => setDiff(null)} /> : null}
    {accountOpen ? <GitAccount api={api} onClose={() => setAccountOpen(false)} onConnected={() => { setAuthor(api.author() ?? author); refresh() }} /> : null}
  </div>
}
