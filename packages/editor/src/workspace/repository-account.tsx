import { useEffect, useRef, useState } from 'react'
import IconBrandGithub from '@tabler/icons-react/dist/esm/icons/IconBrandGithub.mjs'
import IconChevronDown from '@tabler/icons-react/dist/esm/icons/IconChevronDown.mjs'
import type { WorkspaceGitApi } from '@tylina/editor-host/workspace-git'
import { useI18n } from '../app/locale'
import { useGitLocale } from '../git/locale'

/** Shares the Git account boundary; credentials never enter the repository form or URL. */
export function RepositoryAccount({ api, reveal, disabled }: { api: WorkspaceGitApi; reveal: boolean; disabled: boolean }) {
  const git = useGitLocale(), { t } = useI18n()
  const [expanded, setExpanded] = useState(false), [token, setToken] = useState('')
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [account, setAccount] = useState(() => api.account?.current())
  const lifetime = useRef({ active: true, pending: false })
  useEffect(() => {
    const state = lifetime.current; state.active = true
    return () => { state.active = false; if (state.pending) api.cancel() }
  }, [api])
  useEffect(() => { if (reveal) setExpanded(true) }, [reveal])
  useEffect(() => api.onChange(() => setAccount(api.account?.current())), [api])
  if (!api.account) return null
  const connect = async () => {
    if (busy || disabled || !token.trim()) return
    setBusy(true); setError(''); lifetime.current.pending = true
    try {
      await api.account!.connect(token)
      if (lifetime.current.active) { setToken(''); setAccount(api.account!.current()); setExpanded(false) }
    } catch (error) {
      if (lifetime.current.active) setError(error instanceof Error ? error.message : String(error))
    } finally { lifetime.current.pending = false; if (lifetime.current.active) setBusy(false) }
  }
  return <section className="workspaceRepositoryAccount" aria-label={git.account}>
    <button type="button" className="workspaceRepositoryAccountToggle" aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}>
      <IconBrandGithub size={17} /><span>{account ? `GitHub · ${account.login}` : t('links.account')}</span>
      <IconChevronDown size={15} className={expanded ? 'expanded' : ''} />
    </button>
    {expanded && <div className="workspaceRepositoryAccountBody">
      {account ? <><p>{t('links.connectedHint')}</p><button type="button" disabled={busy || disabled}
        onClick={() => { api.account!.disconnect(); setAccount(null); setError('') }}>{git.disconnect}</button></> : <>
        <p>{t('links.accountHint')}</p>
        <label>{git.token}<input type="password" value={token} autoComplete="off" spellCheck={false}
          disabled={busy || disabled} onChange={(event) => setToken(event.currentTarget.value)}
          onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void connect() } }} /></label>
        <p className="workspaceRepositoryTokenHint">{t('links.tokenHint')}</p>
        <div className="workspaceRepositoryAccountActions">
          <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer">{git.createToken}</a>
          <button type="button" disabled={busy || disabled || !token.trim()} onClick={() => { void connect() }}>{busy ? git.connecting : git.connect}</button>
        </div>
      </>}
      {error && <p role="alert" className="workspaceLinksError">{error}</p>}
    </div>}
  </section>
}
