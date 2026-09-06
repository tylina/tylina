import IconHistory from '@tabler/icons-react/dist/esm/icons/IconHistory.mjs'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import IconChevronDown from '@tabler/icons-react/dist/esm/icons/IconChevronDown.mjs'
import IconGitBranch from '@tabler/icons-react/dist/esm/icons/IconGitBranch.mjs'
import IconArrowDown from '@tabler/icons-react/dist/esm/icons/IconArrowDown.mjs'
import IconArrowUp from '@tabler/icons-react/dist/esm/icons/IconArrowUp.mjs'
import IconRefresh from '@tabler/icons-react/dist/esm/icons/IconRefresh.mjs'
import type { WorkspaceGitApi, WorkspaceGitPullPreview, WorkspaceGitStatus } from '@tylina/editor-host/workspace-git'
import { GitBranches } from './branches'
import { GitPull } from './pull'
import { useGitLocale } from './locale'

export function GitSync({ api, status, busy, run, refresh, connect, onHistory, headerActions }: {
  api: WorkspaceGitApi; status: WorkspaceGitStatus | null; busy: boolean
  run(task: () => Promise<void>): Promise<boolean>; refresh(): void; connect(): void; onHistory?(): void
  headerActions: HTMLElement | null
}) {
  const t = useGitLocale()
  const [branches, setBranches] = useState<HTMLElement | null>(null)
  const [pull, setPull] = useState<{ preview: WorkspaceGitPullPreview; returnFocus: HTMLElement | null } | null>(null)
  const [notice, setNotice] = useState('')
  return <>
    {headerActions ? createPortal(<>
      {onHistory ? <button type="button" className="workspaceSidebarViewSwitch" aria-label={t.history} title={t.history} onClick={onHistory}><IconHistory size={14} stroke={1.9} /></button> : null}
      <button type="button" className="workspaceSidebarViewSwitch" aria-label={t.refresh} title={t.refresh} onClick={refresh} disabled={busy}><IconRefresh size={14} stroke={1.9} /></button>
    </>, headerActions) : null}
    <div className="gitRepository"><IconGitBranch size={15} />
      {status?.remote && api.branches && api.openBranch ? <button type="button" className="gitBranchName" title={status.remote} aria-label={`${t.branches}: ${status.branch}`}
        disabled={busy} onClick={(event) => setBranches(event.currentTarget)}><span>{status.branch}</span><IconChevronDown size={12} /></button> : <span>{status?.branch ?? (status ? t.local : '')}</span>}
    {status?.remote ? <div className="gitSyncActions">
      {api.preparePull && status.remoteCapabilities?.pull !== false ? <button type="button" aria-label={t.pull} title={t.pull} disabled={busy} onClick={(event) => {
        const returnFocus = event.currentTarget
        setNotice('')
        void run(async () => { const preview = await api.preparePull!(status.rootPath)
          if (preview) setPull({ preview, returnFocus }); else setNotice(t.upToDate) })
      }}><IconArrowDown size={15} /></button> : null}
      {api.push && status.remoteCapabilities?.push !== false ? <button type="button" aria-label={`${t.push}${status.commits.length ? ` (${status.commits.length})` : ''}`} title={t.push} disabled={busy || !status.outgoing} onClick={() => {
        setNotice('')
        if (api.account && !api.account.current()) connect()
        else void run(() => api.push!(status.rootPath))
      }}><IconArrowUp size={15} />{status.commits.length ? <small>{status.commits.length}</small> : null}</button> : null}
    </div> : null}
    </div>
    {notice ? <p className="gitEmpty" role="status">{notice}</p> : null}
    {branches && status ? <GitBranches api={api} rootPath={status.rootPath} current={status.branch} returnFocus={branches} onClose={() => setBranches(null)} /> : null}
    {pull ? <GitPull api={api} preview={pull.preview} returnFocus={pull.returnFocus} onClose={() => { api.dismissPull?.(pull.preview.id); setPull(null) }}
      onApplied={() => { setPull(null); refresh() }} /> : null}
  </>
}
