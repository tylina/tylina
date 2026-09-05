import { useState } from 'react'
import IconGitBranch from '@tabler/icons-react/dist/esm/icons/IconGitBranch.mjs'
import IconArrowDown from '@tabler/icons-react/dist/esm/icons/IconArrowDown.mjs'
import IconArrowUp from '@tabler/icons-react/dist/esm/icons/IconArrowUp.mjs'
import IconRefresh from '@tabler/icons-react/dist/esm/icons/IconRefresh.mjs'
import type { WorkspaceGitApi, WorkspaceGitPullPreview, WorkspaceGitStatus } from '@tylina/editor-host/workspace-git'
import { GitBranches } from './branches'
import { GitPull } from './pull'
import { useGitLocale } from './locale'

export function GitSync({ api, status, busy, run, refresh, connect }: {
  api: WorkspaceGitApi; status: WorkspaceGitStatus | null; busy: boolean
  run(task: () => Promise<void>): Promise<boolean>; refresh(): void; connect(): void
}) {
  const t = useGitLocale()
  const [branches, setBranches] = useState<HTMLElement | null>(null)
  const [pull, setPull] = useState<{ preview: WorkspaceGitPullPreview; returnFocus: HTMLElement | null } | null>(null)
  const [notice, setNotice] = useState('')
  return <>
    <div className="gitRepository"><IconGitBranch size={15} />
      {status?.remote && api.branches && api.openBranch ? <button type="button" className="gitBranchName" title={status.remote} aria-label={`${t.branches}: ${status.branch}`}
        disabled={busy} onClick={(event) => setBranches(event.currentTarget)}>{status.branch}</button> : <span>{status?.branch ?? t.local}</span>}
      <button type="button" aria-label={t.refresh} title={t.refresh} onClick={refresh} disabled={busy}><IconRefresh size={15} /></button>
    </div>
    {status?.remote ? <div className="gitSyncActions">
      {api.preparePull ? <button type="button" disabled={busy} onClick={(event) => {
        const returnFocus = event.currentTarget
        setNotice('')
        void run(async () => { const preview = await api.preparePull!(status.rootPath)
          if (preview) setPull({ preview, returnFocus }); else setNotice(t.upToDate) })
      }}><IconArrowDown size={14} />{t.pull}</button> : null}
      {api.push ? <button type="button" disabled={busy || !status.outgoing} onClick={() => {
        setNotice('')
        if (api.account && !api.account.current()) connect()
        else void run(() => api.push!(status.rootPath))
      }}><IconArrowUp size={14} />{t.push}{status.commits.length ? <small>{status.commits.length}</small> : null}</button> : null}
    </div> : null}
    {notice ? <p className="gitEmpty" role="status">{notice}</p> : null}
    {branches && status ? <GitBranches api={api} rootPath={status.rootPath} current={status.branch} returnFocus={branches} onClose={() => setBranches(null)} /> : null}
    {pull ? <GitPull api={api} preview={pull.preview} returnFocus={pull.returnFocus} onClose={() => { api.dismissPull?.(pull.preview.id); setPull(null) }}
      onApplied={() => { setPull(null); refresh() }} /> : null}
  </>
}
