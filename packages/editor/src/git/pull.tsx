import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import IconCheck from '@tabler/icons-react/dist/esm/icons/IconCheck.mjs'
import IconCode from '@tabler/icons-react/dist/esm/icons/IconCode.mjs'
import IconEye from '@tabler/icons-react/dist/esm/icons/IconEye.mjs'
import IconFileDescription from '@tabler/icons-react/dist/esm/icons/IconFileDescription.mjs'
import IconFocus2 from '@tabler/icons-react/dist/esm/icons/IconFocus2.mjs'
import IconArrowsDiff from '@tabler/icons-react/dist/esm/icons/IconArrowsDiff.mjs'
import IconUser from '@tabler/icons-react/dist/esm/icons/IconUser.mjs'
import type { WorkspaceState } from '@tylina/document-intelligence'
import type { WorkspaceGitApi, WorkspaceGitDiff, WorkspaceGitMergeChoice, WorkspaceGitPullPreview } from '@tylina/editor-host/workspace-git'
import { useI18n } from '../app/locale'
import { useDialogFocus } from '../app/use-dialog-focus'
import { translateVisualDiffUnavailableReason } from '../history/visual-diff-locale'
import type { WorkspaceHistoryVisualDiffProvider } from '../history/visual-diff'
import { WorkspaceHistoryVisualDiffView } from '../history/visual-diff-ui'
import { GitDiffContent } from './diff'
import { useGitLocale } from './locale'
import { useGitPullVisualDiff } from './use-pull-visual-diff'
const MergeEditor = lazy(() => import('./merge-editor'))

export function GitPull({
  api,
  preview,
  workspace,
  documentIntelligence,
  returnFocus,
  onClose,
  onApplied
}: {
  api: WorkspaceGitApi
  preview: WorkspaceGitPullPreview
  workspace?: WorkspaceState
  documentIntelligence?: WorkspaceHistoryVisualDiffProvider
  returnFocus: HTMLElement | null
  onClose(): void
  onApplied(): void
}) {
  const t = useGitLocale(), ref = useRef<HTMLElement>(null)
  const { t: translate } = useI18n()
  const items = [...preview.conflicts.map((conflict) => ({ path: conflict.path, conflict })), ...preview.changes.map(({ path }) => ({ path, conflict: null }))]
  const [selected, setSelected] = useState(items[0]?.path ?? ''), [file, setFile] = useState(selected)
  const [side, setSide] = useState<'remote' | 'base'>('remote')
  const [choices, setChoices] = useState<Record<string, WorkspaceGitMergeChoice>>(emptyRecord)
  const [diff, setDiff] = useState<(WorkspaceGitDiff & { suggestion?: string }) | null>(null)
  const [drafts, setDrafts] = useState<Record<string, string>>(emptyRecord), [editing, setEditing] = useState(false)
  const [diffView, setDiffView] = useState<'visual' | 'source'>('visual')
  const [visualRequestRevision, setVisualRequestRevision] = useState(0)
  const [showAllVisualPages, setShowAllVisualPages] = useState(false)
  const [busy, setBusy] = useState(false), [loading, setLoading] = useState(false), [error, setError] = useState('')
  const [author, setAuthor] = useState(() => api.author() ?? { name: '', email: '' })
  const [editingAuthor, setEditingAuthor] = useState(() => !api.author())
  useDialogFocus(true, ref, () => { if (busy) api.cancel(); else onClose() }, returnFocus)
  const conflict = items.find(({ path }) => path === selected)?.conflict
  const selectedChoice = ownValue(choices, selected)
  const selectedDraft = ownValue(drafts, selected)
  const unresolved = preview.conflicts.filter(({ path }) => !hasOwn(choices, path)).length
  const visualEligible = !conflict && !editing && side === 'remote' && file === selected
  const visualDiff = useGitPullVisualDiff({
    api,
    provider: documentIntelligence,
    workspace,
    preview,
    filePath: file,
    enabled: visualEligible && diffView === 'visual',
    requestRevision: visualRequestRevision
  })
  const visualUnavailable = visualDiff.status === 'unavailable'
  const visualRetryable = visualUnavailable && visualDiff.reason === 'preview-unavailable'
  const activeDiffView = diffView === 'source' || !visualEligible || visualUnavailable
    ? 'source'
    : 'visual'
  const visualUnavailableLabel = visualUnavailable
    ? translateVisualDiffUnavailableReason(visualDiff.reason, translate)
    : ''
  useEffect(() => {
    if (!file) return
    let live = true
    setLoading(true); setDiff(null); setError('')
    void api.pullDiff!({ id: preview.id, rootPath: preview.rootPath, path: file, side }).then((result) => { if (live) setDiff(result) })
      .catch((error: unknown) => { if (live) setError(error instanceof Error ? error.message : String(error)) })
      .finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [api, preview.id, file, side])
  useEffect(() => {
    setDiffView('visual')
    setVisualRequestRevision(0)
    setShowAllVisualPages(false)
  }, [selected, file, side])
  const choose = (choice: WorkspaceGitMergeChoice) => setChoices((old) => withValue(old, selected, choice))
  const edit = () => {
    if (diff?.suggestion === undefined) return
    setDrafts((old) => hasOwn(old, selected) ? old : withValue(old, selected, diff.suggestion!))
    setChoices((old) => withoutValue(old, selected))
    setEditing(true)
  }
  const apply = async () => {
    setBusy(true); setError('')
    try { await api.applyPull!({ id: preview.id, rootPath: preview.rootPath, choices, author }); onApplied() }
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
            <span>{path}</span>{conflict ? hasOwn(choices, path) ? <IconCheck size={14} aria-label={t.resolved} /> : <small>{t.conflict}</small> : null}
          </button></li>)}</ul></nav>
        <div className="gitPullDetail">
          {conflict ? <div className="gitConflictActions">
            <div className="gitConflictToolbar"><label>{t.resolution}<select aria-label={t.resolution} disabled={busy}
              value={editing || typeof selectedChoice === 'object' ? 'manual' : selectedChoice ?? ''}
              onChange={(event) => { const value = event.currentTarget.value; if (value === 'manual') edit(); else { choose(value as 'local' | 'remote' | 'base'); setEditing(false) } }}>
              <option value="" disabled>{t.chooseResolution}</option>
              {(['local', 'remote', 'base'] as const).map((choice) => <option key={choice} value={choice}>{t[`use_${choice}`]}</option>)}
              {canEdit ? <option value="manual">{t.editResult}</option> : null}
            </select></label>
              {canEdit ? <button type="button" className="gitConflictView" disabled={busy} aria-label={editing ? t.showComparison : t.editResult}
                title={editing ? t.showComparison : t.editResult} onClick={() => { if (editing) setEditing(false); else edit() }}>
                {editing ? <IconArrowsDiff size={16} /> : <IconCode size={16} />}</button> : null}
            </div>
            <p>{t[conflict.kind]}</p>
            {conflict.kind === 'file-directory' || conflict.kind === 'rename' ? <label>{t.compareFile}<select value={file} disabled={busy} onChange={(event) => setFile(event.currentTarget.value)}>
              {[...new Set([conflict.path, ...conflict.local, ...conflict.remote, ...conflict.base])].map((path) => <option key={path}>{path}</option>)}</select></label> : null}
            {!editing ? <div><label>{t.compareWith}<select value={side} disabled={busy} onChange={(event) => { setSide(event.currentTarget.value as typeof side); setEditing(false) }}>
              <option value="remote">{t.remoteVersion}</option><option value="base">{t.baseVersion}</option></select></label>
              </div> : null}
          </div> : null}
          {editing ? <><p className="gitMergeHint">{t.editHint}</p>
            <Suspense fallback={<p className="gitEmpty">{t.loading}</p>}><MergeEditor key={selected} path={selected}
              label={t.mergeDraft} initial={selectedDraft ?? ''} disabled={busy} onChange={(text) => {
              setDrafts((old) => withValue(old, selected, text))
              setChoices((old) => withoutValue(old, selected))
            }} /></Suspense>
            <button className="gitUseEdited" type="button" disabled={busy} aria-pressed={typeof selectedChoice === 'object'} onClick={() => choose({ text: selectedDraft ?? '' })}>{t.useEdited}</button>
          </> : <>
            <div className="workspaceHistoryViewBar gitPullViewBar">
              <div className="workspaceHistoryViewSwitch" role="tablist" aria-label={translate('history.diffView')}>
                <button type="button" role="tab" aria-selected={activeDiffView === 'visual'}
                  data-active={activeDiffView === 'visual' ? 'true' : 'false'}
                  disabled={!visualEligible || (visualUnavailable && !visualRetryable)}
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
            </div>
            {activeDiffView === 'visual'
              ? visualDiff.status === 'available'
                ? <WorkspaceHistoryVisualDiffView diff={visualDiff.diff} showAllPages={showAllVisualPages} />
                : <div className="workspaceHistoryVisualLoading" role="status"><span /><p>{translate('history.visualLoading')}</p></div>
              : loading
                ? <p className="gitEmpty" role="status">{t.loading}</p>
                : diff
                  ? <><p className="gitMergeHint">{t.localVersion} → {side === 'base' ? t.baseVersion : t.remoteVersion}</p><GitDiffContent diff={diff} /></>
                  : <p className="gitEmpty">{t.noFileChanges}</p>}
          </>}
        </div>
      </div>
      {preview.mergeCommit && editingAuthor ? <div className="gitMergeAuthor"><label>{t.name}<input autoFocus aria-label={t.name} value={author.name} disabled={busy} onChange={(event) => setAuthor({ ...author, name: event.currentTarget.value })} /></label>
        <label>{t.email}<input aria-label={t.email} value={author.email} type="email" disabled={busy} onChange={(event) => setAuthor({ ...author, email: event.currentTarget.value })} /></label></div> : null}
      <footer><span role="status">{unresolved ? `${unresolved} ${t.unresolved}` : preview.conflicts.length ? t.allResolved : ''}</span>
        {preview.mergeCommit ? <button type="button" className="gitMergeAuthorToggle" disabled={busy} aria-label={t.editAuthor}
          aria-expanded={editingAuthor} title={`${t.editAuthor} · ${author.name} <${author.email}>`} onClick={() => setEditingAuthor(!editingAuthor)}><IconUser size={16} /></button> : null}
        <button type="button" onClick={() => { if (busy) api.cancel(); else onClose() }}>{t.cancel}</button>
        <button type="button" disabled={busy || unresolved > 0 || (preview.mergeCommit && (!author.name.trim() || !author.email.trim()))}
          onClick={() => void apply()}>{busy ? t.applying : t.applyPull}</button></footer>
    </section>
  </div>, document.body)
}

function emptyRecord<T>(): Record<string, T> {
  return Object.create(null) as Record<string, T>
}

function hasOwn<T>(record: Record<string, T>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key)
}

function ownValue<T>(record: Record<string, T>, key: string): T | undefined {
  return hasOwn(record, key) ? record[key] : undefined
}

function withValue<T>(record: Record<string, T>, key: string, value: T): Record<string, T> {
  const next = Object.assign(emptyRecord<T>(), record)
  next[key] = value
  return next
}

function withoutValue<T>(record: Record<string, T>, key: string): Record<string, T> {
  if (!hasOwn(record, key)) return record
  const next = Object.assign(emptyRecord<T>(), record)
  delete next[key]
  return next
}
