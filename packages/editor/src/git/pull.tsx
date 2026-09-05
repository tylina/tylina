import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import IconCheck from '@tabler/icons-react/dist/esm/icons/IconCheck.mjs'
import type { WorkspaceGitApi, WorkspaceGitDiff, WorkspaceGitMergeChoice, WorkspaceGitPullPreview } from '@tylina/editor-host/workspace-git'
import { useDialogFocus } from '../app/use-dialog-focus'
import { GitDiffContent } from './diff'
import { useGitLocale } from './locale'
const MergeEditor = lazy(() => import('./merge-editor'))

export function GitPull({ api, preview, returnFocus, onClose, onApplied }: {
  api: WorkspaceGitApi; preview: WorkspaceGitPullPreview; returnFocus: HTMLElement | null; onClose(): void; onApplied(): void
}) {
  const t = useGitLocale(), ref = useRef<HTMLElement>(null)
  const items = [...preview.conflicts.map((conflict) => ({ path: conflict.path, conflict })), ...preview.changes.map(({ path }) => ({ path, conflict: null }))]
  const [selected, setSelected] = useState(items[0]?.path ?? ''), [file, setFile] = useState(selected)
  const [side, setSide] = useState<'remote' | 'base'>('remote'), [choices, setChoices] = useState<Record<string, WorkspaceGitMergeChoice>>({})
  const [diff, setDiff] = useState<(WorkspaceGitDiff & { suggestion?: string }) | null>(null)
  const [drafts, setDrafts] = useState<Record<string, string>>({}), [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false), [loading, setLoading] = useState(false), [error, setError] = useState('')
  const [author, setAuthor] = useState(() => api.author() ?? { name: '', email: '' })
  useDialogFocus(true, ref, () => { if (busy) api.cancel(); else onClose() }, returnFocus)
  const conflict = items.find(({ path }) => path === selected)?.conflict
  const unresolved = preview.conflicts.filter(({ path }) => !choices[path]).length
  useEffect(() => {
    if (!file) return
    let live = true
    setLoading(true); setDiff(null)
    void api.pullDiff!({ id: preview.id, path: file, side }).then((result) => { if (live) setDiff(result) })
      .catch((error: unknown) => { if (live) setError(error instanceof Error ? error.message : String(error)) })
      .finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [api, preview.id, file, side])
  const choose = (choice: WorkspaceGitMergeChoice) => setChoices((old) => ({ ...old, [selected]: choice }))
  const apply = async () => {
    setBusy(true); setError('')
    try { await api.applyPull!({ id: preview.id, choices, author }); onApplied() }
    catch (error) { if (!(error instanceof Error && error.name === 'AbortError')) setError(error instanceof Error ? error.message : String(error)) }
    finally { setBusy(false) }
  }
  const canEdit = diff?.suggestion !== undefined && diff.suggestion.length <= 2 * 1024 * 1024
  return createPortal(<div className="editorToolOverlay">
    <section className="editorToolWindow gitPull gitModal" ref={ref} role="dialog" aria-modal="true" aria-label={t.reviewPull}>
      <header><div><strong>{t.reviewPull}</strong><small>{preview.remoteCommit.slice(0, 7)} · {preview.mergeCommit ? t.mergeCommit : t.fastForward}</small></div>
        <button type="button" aria-label={t.close} disabled={busy} onClick={onClose}><IconX size={16} /></button></header>
      <p className="gitPullHint">{t.pullHint}</p>
      {error ? <p className="gitError" role="alert">{error}</p> : null}
      <div className="gitPullBody">
        <nav aria-label={t.remoteChanges}><ul>{items.map(({ path, conflict }) => <li key={path}>
          <button type="button" aria-current={selected === path ? 'true' : undefined} disabled={busy} onClick={() => { setSelected(path); setFile(path); setEditing(false) }}>
            <span>{path}</span>{conflict ? choices[path] ? <IconCheck size={14} aria-label={t.resolved} /> : <small>{t.conflict}</small> : null}
          </button></li>)}</ul></nav>
        <div className="gitPullDetail">
          {conflict ? <div className="gitConflictActions">
            <p>{t[conflict.kind]}</p><div>{(['local', 'remote', 'base'] as const).map((choice) => <button type="button" key={choice} disabled={busy}
              aria-pressed={choices[selected] === choice} onClick={() => { choose(choice); setEditing(false) }}>{t[`use_${choice}`]}</button>)}</div>
            {conflict.kind === 'file-directory' ? <label>{t.compareFile}<select value={file} onChange={(event) => setFile(event.currentTarget.value)}>
              {[...new Set([conflict.path, ...conflict.local, ...conflict.remote, ...conflict.base])].map((path) => <option key={path}>{path}</option>)}</select></label> : null}
            <div><label>{t.compareWith}<select value={side} disabled={busy} onChange={(event) => { setSide(event.currentTarget.value as typeof side); setEditing(false) }}>
              <option value="remote">{t.remoteVersion}</option><option value="base">{t.baseVersion}</option></select></label>
              {canEdit ? <button type="button" disabled={busy} onClick={() => { setDrafts((old) => ({ ...old, [selected]: old[selected] ?? diff!.suggestion! })); setEditing(!editing) }}>{editing ? t.showComparison : t.editResult}</button> : null}</div>
          </div> : null}
          {editing ? <><p className="gitMergeHint">{t.editHint}</p>
            <Suspense fallback={<p className="gitEmpty">{t.loading}</p>}><MergeEditor key={selected} label={t.mergeDraft} initial={drafts[selected]} disabled={busy} onChange={(text) => {
              setDrafts((old) => ({ ...old, [selected]: text }))
              setChoices((old) => { const next = { ...old }; delete next[selected]; return next })
            }} /></Suspense>
            <button className="gitUseEdited" type="button" disabled={busy} aria-pressed={typeof choices[selected] === 'object'} onClick={() => choose({ text: drafts[selected] })}>{t.useEdited}</button>
          </> : loading ? <p className="gitEmpty" role="status">{t.loading}</p> : diff ? <><p className="gitMergeHint">{t.localVersion} → {side === 'base' ? t.baseVersion : t.remoteVersion}</p><GitDiffContent diff={diff} /></> : <p className="gitEmpty">{t.noFileChanges}</p>}
        </div>
      </div>
      {preview.mergeCommit ? <div className="gitMergeAuthor"><label>{t.name}<input aria-label={t.name} value={author.name} disabled={busy} onChange={(event) => setAuthor({ ...author, name: event.currentTarget.value })} /></label>
        <label>{t.email}<input aria-label={t.email} value={author.email} type="email" disabled={busy} onChange={(event) => setAuthor({ ...author, email: event.currentTarget.value })} /></label></div> : null}
      <footer><span role="status">{unresolved ? `${unresolved} ${t.unresolved}` : preview.conflicts.length ? t.allResolved : ''}</span>
        <button type="button" onClick={() => { if (busy) api.cancel(); else onClose() }}>{t.cancel}</button>
        <button type="button" disabled={busy || unresolved > 0 || (preview.mergeCommit && (!author.name.trim() || !author.email.trim()))}
          onClick={() => void apply()}>{busy ? t.applying : t.applyPull}</button></footer>
    </section>
  </div>, document.body)
}
