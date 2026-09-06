import { useEffect, useState } from 'react'
import IconCheck from '@tabler/icons-react/dist/esm/icons/IconCheck.mjs'
import IconCopy from '@tabler/icons-react/dist/esm/icons/IconCopy.mjs'
import IconGitCommit from '@tabler/icons-react/dist/esm/icons/IconGitCommit.mjs'
import type { WorkspaceGitCommitDetail } from '@tylina/editor-host/workspace-git'
import { useI18n } from '../app/locale'
import { useGitLocale } from './locale'

export function GitCommitHeader({ detail, parent, onParentChange, onSelectCommit }: {
  detail: WorkspaceGitCommitDetail
  parent: number
  onParentChange(index: number): void
  onSelectCommit(oid: string): void
}) {
  const { commit } = detail, t = useGitLocale(), { locale } = useI18n()
  const [copied, setCopied] = useState(false), [error, setError] = useState('')
  useEffect(() => { setCopied(false); setError('') }, [commit.oid])
  const newline = commit.message.indexOf('\n')
  const subject = newline < 0 ? commit.message : commit.message.slice(0, newline)
  const body = newline < 0 ? '' : commit.message.slice(newline + 1).trim()
  const date = new Date(commit.timestamp * 1000)
  return <header className="gitCommitDetailHeader">
    <div className="gitCommitSubject"><h3>{subject}</h3>
      <button type="button" aria-label={copied ? t.copied : t.copyCommit} title={`${copied ? t.copied : t.copyCommit} · ${commit.oid}`}
        onClick={() => { setError(''); void navigator.clipboard.writeText(commit.oid).then(() => setCopied(true)).catch((error) => setError(String(error))) }}>
        {copied ? <IconCheck size={16} /> : <IconCopy size={16} />}</button>
    </div>
    {body ? <p>{body}</p> : null}
    <div className="gitCommitMetadata"><span title={`${commit.author.name} <${commit.author.email}>`}>{commit.author.name}
      <span className="gitCommitEmail"> &lt;{commit.author.email}&gt;</span></span>
      <time dateTime={date.toISOString()}>{new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date)}</time>
      <code title={commit.oid}>{commit.oid.slice(0, 7)}</code>
      {commit.unpublished ? <small>{t.unpublished}</small> : null}
    </div>
    <div className="gitCommitParent">
      {commit.parents.length > 1 ? <label>{t.parent}<select aria-label={t.parent} value={parent} onChange={(event) => onParentChange(Number(event.currentTarget.value))}>
        {commit.parents.map((oid, index) => <option key={oid} value={index}>{index + 1} · {oid.slice(0, 7)}</option>)}
      </select></label> : commit.parents[0] ? <>
        <span>{t.parent}</span><button type="button" aria-label={t.viewParent} title={`${t.viewParent} · ${commit.parents[0]}`}
          onClick={() => onSelectCommit(commit.parents[0])}><IconGitCommit size={14} /><code>{commit.parents[0].slice(0, 7)}</code></button>
      </> : <span>{t.rootCommit}</span>}
    </div>
    {error ? <p className="gitError" role="alert">{error}</p> : null}
  </header>
}
