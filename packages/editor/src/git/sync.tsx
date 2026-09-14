import IconHistory from '@tabler/icons-react/dist/esm/icons/IconHistory.mjs'
import IconPilcrow from '@tabler/icons-react/dist/esm/icons/IconPilcrow.mjs'
import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import IconChevronDown from '@tabler/icons-react/dist/esm/icons/IconChevronDown.mjs'
import IconGitBranch from '@tabler/icons-react/dist/esm/icons/IconGitBranch.mjs'
import IconArrowDown from '@tabler/icons-react/dist/esm/icons/IconArrowDown.mjs'
import IconArrowUp from '@tabler/icons-react/dist/esm/icons/IconArrowUp.mjs'
import IconRefresh from '@tabler/icons-react/dist/esm/icons/IconRefresh.mjs'
import type { WorkspaceState } from '@tylina/document-intelligence'
import type { WorkspaceGitApi, WorkspaceGitPullPreview, WorkspaceGitStatus } from '@tylina/editor-host/workspace-git'
import type { WorkspaceHistoryVisualDiffProvider } from '../history/visual-diff'
import { GitBranches } from './branches'
import { GitPull } from './pull'
import { GitPullPreparing } from './pull-preparing'
import { useGitLocale } from './locale'

export function GitSync({
  api,
  status,
  workspace,
  documentIntelligence,
  busy,
  run,
  refresh,
  connect,
  onHistory,
  onParagraphHistory,
  paragraphHistoryEnabled = false,
  paragraphHistoryHint,
  prepareMutation,
  headerActions
}: {
  api: WorkspaceGitApi; status: WorkspaceGitStatus | null; busy: boolean
  workspace?: WorkspaceState
  documentIntelligence?: WorkspaceHistoryVisualDiffProvider
  run(task: () => Promise<void>, options?: { cancellable?: boolean }): Promise<boolean>
  refresh(): void; connect(): void; onHistory?(): void
  onParagraphHistory?(): void
  paragraphHistoryEnabled?: boolean
  paragraphHistoryHint?: string
  prepareMutation(rootPath: string): Promise<boolean>
  headerActions: HTMLElement | null
}) {
  const t = useGitLocale()
  const [branches, setBranches] = useState<HTMLElement | null>(null)
  const [pull, setPull] = useState<{ preview: WorkspaceGitPullPreview; returnFocus: HTMLElement | null } | null>(null)
  const [preparingPull, setPreparingPull] = useState<{ id: number; returnFocus: HTMLElement | null } | null>(null)
  const pullPreparation = useRef(0)
  const [notice, setNotice] = useState('')
  const canOpenBranches = Boolean(
    api.branches && api.openBranch &&
    (api.localNative ? status?.repository : status?.remote)
  )
  const canViewHistory = Boolean(onHistory && status?.availability !== 'workspace-required')
  const branchLabel = status?.branch ?? (status?.repository ? t.detachedHead : null)
  return <>
    {headerActions ? createPortal(<>
      {onParagraphHistory ? <button type="button" className="workspaceSidebarViewSwitch"
        aria-label={t.paragraphHistory} title={paragraphHistoryHint ?? t.paragraphHistoryHint}
        disabled={busy || !paragraphHistoryEnabled} onClick={onParagraphHistory}>
        <IconPilcrow size={14} stroke={1.9} />
      </button> : null}
      {canViewHistory ? <button type="button" className="workspaceSidebarViewSwitch" aria-label={t.history} title={t.history} onClick={onHistory}><IconHistory size={14} stroke={1.9} /></button> : null}
      <button type="button" className="workspaceSidebarViewSwitch" aria-label={t.refresh} title={t.refresh} onClick={refresh} disabled={busy}><IconRefresh size={14} stroke={1.9} /></button>
    </>, headerActions) : null}
    <div className="gitRepository"><IconGitBranch size={15} />
      {canOpenBranches && status ? <button type="button" className="gitBranchName" title={status.remote ?? branchLabel ?? t.branches} aria-label={`${t.branches}: ${branchLabel ?? ''}`}
        disabled={busy} onClick={(event) => setBranches(event.currentTarget)}><span>{branchLabel}</span><IconChevronDown size={12} /></button> : <span>{branchLabel ?? (status ? t.local : '')}</span>}
    {status?.remote ? <div className="gitSyncActions">
      {api.preparePull && status.remoteCapabilities?.pull !== false ? <button type="button" aria-label={t.pull} title={t.pull} disabled={busy} onClick={(event) => {
        const returnFocus = event.currentTarget
        const id = ++pullPreparation.current
        const ensureActive = () => {
          if (id === pullPreparation.current) return
          const error = new Error('Pull preparation cancelled')
          error.name = 'AbortError'
          throw error
        }
        setNotice('')
        setPreparingPull({ id, returnFocus })
        void run(async () => {
          if (api.localNative) {
            if (!await prepareMutation(status.rootPath)) throw new Error(t.gitSaveBlocked)
            ensureActive()
            await api.status(status.rootPath)
            ensureActive()
          }
          const preview = await api.preparePull!(status.rootPath)
          if (id !== pullPreparation.current) {
            if (preview) api.dismissPull?.({ id: preview.id, rootPath: preview.rootPath })
            ensureActive()
          }
          if (preview) setPull({ preview, returnFocus }); else setNotice(t.upToDate) }, { cancellable: true })
          .finally(() => setPreparingPull((current) => current?.id === id ? null : current))
      }}><IconArrowDown size={15} /></button> : null}
      {api.push && status.remoteCapabilities?.push !== false ? <button type="button" aria-label={`${t.push}${status.commits.length ? ` (${status.commits.length})` : ''}`} title={t.push} disabled={busy || !status.outgoing} onClick={() => {
        setNotice('')
        if (api.account && !api.account.current()) connect()
        else void run(() => api.push!(status.rootPath), { cancellable: true })
      }}><IconArrowUp size={15} />{status.commits.length ? <small>{status.commits.length}</small> : null}</button> : null}
    </div> : null}
    </div>
    {notice ? <p className="gitEmpty" role="status">{notice}</p> : null}
    {branches && status ? <GitBranches api={api} rootPath={status.rootPath} current={status.branch}
      prepareBranchSwitch={prepareMutation} returnFocus={branches} onClose={() => setBranches(null)} /> : null}
    {preparingPull && !pull ? <GitPullPreparing returnFocus={preparingPull.returnFocus} onCancel={() => {
      pullPreparation.current++
      setPreparingPull(null)
      api.cancel()
    }} /> : null}
    {pull ? <GitPull api={api} preview={pull.preview} workspace={workspace}
      documentIntelligence={documentIntelligence} returnFocus={pull.returnFocus} onClose={() => {
      api.dismissPull?.({ id: pull.preview.id, rootPath: pull.preview.rootPath }); setPull(null)
    }}
      onApplied={() => { setPull(null); refresh() }} /> : null}
  </>
}
