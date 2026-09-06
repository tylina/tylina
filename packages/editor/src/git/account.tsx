import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import type { WorkspaceGitApi } from '@tylina/editor-host/workspace-git'
import { useDialogFocus } from '../app/use-dialog-focus'
import { useGitLocale } from './locale'

export function GitAccount({ api, onClose, onConnected }: { api: WorkspaceGitApi; onClose(): void; onConnected(): void }) {
  const t = useGitLocale(), ref = useRef<HTMLElement>(null)
  const [token, setToken] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const account = api.account?.current()
  const closed = useRef(false)
  const close = () => { closed.current = true; api.cancel(); setToken(''); onClose() }
  useDialogFocus(true, ref, close)
  return createPortal(<div className="editorToolOverlay" onMouseDown={(event) => { if (event.target === event.currentTarget) close() }}>
    <section className="editorToolWindow gitAccount" ref={ref} role="dialog" aria-modal="true" aria-label={account ? t.account : t.connect}>
      <header><strong>{account ? t.account : t.connect}</strong><button type="button" aria-label={t.close} onClick={close}><IconX size={16} /></button></header>
      {account ? <div className="gitConnectedAccount"><strong>{account.login}</strong><p>{t.commitHint}</p>
        <button type="button" onClick={() => { api.account!.disconnect(); onConnected(); onClose() }}>{t.disconnect}</button>
      </div> : <form onSubmit={(event) => { event.preventDefault(); if (busy || !api.account) return; setBusy(true); setError('')
        void api.account.connect(token).then(() => { if (!closed.current) { setToken(''); onConnected(); onClose() } }).catch((error: unknown) => {
          if (!closed.current) setError(error instanceof Error ? error.message : String(error))
        }).finally(() => { if (!closed.current) setBusy(false) })
      }}>
        <label>{t.token}<input aria-label={t.token} type="password" value={token} onChange={(event) => setToken(event.currentTarget.value)}
          autoComplete="off" spellCheck={false} disabled={busy} required /></label>
        <p>{t.tokenHint}</p><a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer">{t.createToken}</a>
        {error ? <p role="alert" className="gitError">{error}</p> : null}
        <footer><button type="button" onClick={close}>{t.cancel}</button><button type="submit" disabled={busy || !token.trim()}>{busy ? t.connecting : t.connect}</button></footer>
      </form>}
    </section>
  </div>, document.body)
}
