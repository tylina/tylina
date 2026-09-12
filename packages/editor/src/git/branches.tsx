import { useEffect, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import IconCheck from '@tabler/icons-react/dist/esm/icons/IconCheck.mjs'
import type { WorkspaceGitApi } from '@tylina/editor-host/workspace-git'
import { useDialogFocus } from '../app/use-dialog-focus'
import { useGitLocale } from './locale'

export function GitBranches({ api, rootPath, current, prepareBranchSwitch, returnFocus, onClose }: {
  api: WorkspaceGitApi; rootPath: string; current: string | null
  prepareBranchSwitch(rootPath: string): Promise<boolean>
  returnFocus: HTMLElement | null; onClose(): void
}) {
  const t = useGitLocale(), ref = useRef<HTMLElement>(null)
  const [names, setNames] = useState<string[]>([]), [page, setPage] = useState(1), [more, setMore] = useState(false)
  const [query, setQuery] = useState(''), [branchName, setBranchName] = useState('')
  const [error, setError] = useState(''), [loading, setLoading] = useState(true)
  const [opening, setOpening] = useState(false), [creating, setCreating] = useState(false)
  const busy = opening || creating
  useDialogFocus(true, ref, () => { if (!busy) onClose() }, returnFocus)
  useEffect(() => {
    let live = true
    setLoading(true); setError('')
    if (page === 1) setNames([])
    void api.branches!(rootPath, page).then((result) => {
      if (live) { setNames((old) => [...new Set([...old, ...result.names])]); setMore(result.more) }
    }).catch((error: unknown) => { if (live) setError(error instanceof Error ? error.message : String(error)) })
      .finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [api, rootPath, page])
  const open = async (name: string) => {
    if (name === current) { onClose(); return }
    setOpening(true); setError('')
    try {
      if (api.localNative && !await prepareBranchSwitch(rootPath)) {
        setError(t.branchSwitchBlocked)
        return
      }
      await api.openBranch!(rootPath, name)
      onClose()
    }
    catch (error) { setError(error instanceof Error ? error.message : String(error)) }
    finally { setOpening(false) }
  }
  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!api.createBranch || !branchName.trim()) return
    setCreating(true); setError('')
    try {
      if (api.localNative && !await prepareBranchSwitch(rootPath)) {
        setError(t.branchSwitchBlocked)
        return
      }
      await api.createBranch({ rootPath, name: branchName.trim() })
      onClose()
    } catch (error) { setError(error instanceof Error ? error.message : String(error)) }
    finally { setCreating(false) }
  }
  return createPortal(<div className="editorToolOverlay">
    <section className="editorToolWindow gitBranches gitModal" ref={ref} role="dialog" aria-modal="true" aria-label={t.branches}>
      <header><strong>{t.branches}</strong><button type="button" aria-label={t.close} disabled={busy} onClick={onClose}><IconX size={16} /></button></header>
      {api.createBranch ? <form className="gitBranchCreate" onSubmit={(event) => void create(event)}>
        <label><span>{t.newBranch}</span><input value={branchName} onChange={(event) => setBranchName(event.currentTarget.value)} /></label>
        <button type="submit" disabled={busy || !branchName.trim()}>{t.createBranch}</button>
      </form> : null}
      <label className="gitBranchSearch"><span>{t.findBranch}</span><input autoFocus value={query} onChange={(event) => setQuery(event.currentTarget.value)} /></label>
      <p className="gitHint">{api.localNative ? t.branchHintNative : t.branchHint}</p>
      {error ? <p className="gitError" role="alert">{error}</p> : null}
      <ul>{names.filter((name) => name.toLocaleLowerCase().includes(query.toLocaleLowerCase())).map((name) => <li key={name}>
        <button type="button" disabled={busy} onClick={() => void open(name)}><span>{name}</span>{name === current ? <IconCheck size={14} aria-label={t.currentBranch} /> : null}</button>
      </li>)}</ul>
      {!loading && !error && names.filter((name) => name.toLocaleLowerCase().includes(query.toLocaleLowerCase())).length === 0
        ? <p className="gitEmpty" role="status">{t.noMatchingBranches}</p> : null}
      <footer>{loading || busy ? <span role="status">{t.loading}</span> : more ? <button type="button" onClick={() => setPage(page + 1)}>{t.moreBranches}</button> : null}
        <button type="button" disabled={busy} onClick={onClose}>{t.cancel}</button></footer>
    </section>
  </div>, document.body)
}
