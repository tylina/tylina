import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import IconCheck from '@tabler/icons-react/dist/esm/icons/IconCheck.mjs'
import type { WorkspaceGitApi } from '@tylina/editor-host/workspace-git'
import { useDialogFocus } from '../app/use-dialog-focus'
import { useGitLocale } from './locale'

export function GitBranches({ api, rootPath, current, returnFocus, onClose }: {
  api: WorkspaceGitApi; rootPath: string; current: string | null; returnFocus: HTMLElement | null; onClose(): void
}) {
  const t = useGitLocale(), ref = useRef<HTMLElement>(null)
  const [names, setNames] = useState<string[]>([]), [page, setPage] = useState(1), [more, setMore] = useState(false)
  const [query, setQuery] = useState(''), [error, setError] = useState(''), [loading, setLoading] = useState(true), [opening, setOpening] = useState(false)
  useDialogFocus(true, ref, () => { if (opening) api.cancel(); else onClose() }, returnFocus)
  useEffect(() => {
    let live = true
    setLoading(true); setError('')
    void api.branches!(rootPath, page).then((result) => {
      if (live) { setNames((old) => [...new Set([...old, ...result.names])]); setMore(result.more) }
    }).catch((error: unknown) => { if (live) setError(error instanceof Error ? error.message : String(error)) })
      .finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [api, rootPath, page])
  const open = async (name: string) => {
    if (name === current) { onClose(); return }
    setOpening(true); setError('')
    try { await api.openBranch!(rootPath, name); onClose() }
    catch (error) { setError(error instanceof Error ? error.message : String(error)) }
    finally { setOpening(false) }
  }
  return createPortal(<div className="editorToolOverlay">
    <section className="editorToolWindow gitBranches gitModal" ref={ref} role="dialog" aria-modal="true" aria-label={t.branches}>
      <header><strong>{t.branches}</strong><button type="button" aria-label={t.close} disabled={opening} onClick={onClose}><IconX size={16} /></button></header>
      <label className="gitBranchSearch"><span>{t.findBranch}</span><input autoFocus value={query} onChange={(event) => setQuery(event.currentTarget.value)} /></label>
      <p className="gitHint">{t.branchHint}</p>
      {error ? <p className="gitError" role="alert">{error}</p> : null}
      <ul>{names.filter((name) => name.toLocaleLowerCase().includes(query.toLocaleLowerCase())).map((name) => <li key={name}>
        <button type="button" disabled={opening} onClick={() => void open(name)}><span>{name}</span>{name === current ? <IconCheck size={14} aria-label={t.currentBranch} /> : null}</button>
      </li>)}</ul>
      <footer>{loading || opening ? <span role="status">{t.loading}</span> : more ? <button type="button" onClick={() => setPage(page + 1)}>{t.moreBranches}</button> : null}
        <button type="button" onClick={() => { if (opening) api.cancel(); else onClose() }}>{t.cancel}</button></footer>
    </section>
  </div>, document.body)
}
