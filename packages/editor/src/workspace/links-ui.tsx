import { useEffect, useRef, useState, type FormEvent } from 'react'
import IconLink from '@tabler/icons-react/dist/esm/icons/IconLink.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import { useEditorHost } from '../app/editor-host'
import { useI18n } from '../app/locale'
import { useDialogFocus } from '../app/use-dialog-focus'
import './links.css'

export function WorkspaceLinks() {
  const host = useEditorHost()
  const api = host?.workspaceLinks
  const { t } = useI18n()
  const [mode, setMode] = useState<'open' | 'share' | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<{ completed: number; total: number } | null>(null)
  const [backgroundProgress, setBackgroundProgress] = useState<{ id: string; completed: number; total: number } | null>(null)
  const [links, setLinks] = useState<{ local: string; remote?: string } | null>(null)
  const request = useRef<string | null>(null)
  const dialog = useRef<HTMLElement>(null)
  const close = () => { if (request.current) api?.cancel(request.current); request.current = null; setMode(null); setBusy(false) }
  useDialogFocus(mode !== null, dialog, close)
  useEffect(() => api?.onShow((next) => { setError(''); setProgress(null); setLinks(null); setMode(next) }), [api])
  useEffect(() => api?.onProgress((value) => {
    if (value.id === request.current) setProgress(value.total ? value : null)
    else setBackgroundProgress((current) => value.finished ? current?.id === value.id ? null : current : value)
  }), [api])
  useEffect(() => () => { if (request.current) api?.cancel(request.current) }, [api])
  useEffect(() => {
    if (mode !== 'share' || !api) return
    let live = true
    void api.share().then((value) => { if (live) setLinks(value) }, (error: unknown) => { if (live) setError(String(error)) })
    return () => { live = false }
  }, [api, mode])
  if (!api) return null
  if (!mode) return backgroundProgress ? <div className="workspaceLinkProgress" role="status">
    <span>{backgroundProgress.total ? t('links.progress', backgroundProgress) : t('links.opening')}</span>
    <button type="button" onClick={() => api.cancel(backgroundProgress.id)}>{t('links.cancel')}</button>
  </div> : null
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const id = crypto.randomUUID()
    request.current = id
    setBusy(true); setError(''); setProgress(null)
    try {
      const opened = await api.open({ id, url: String(values.get('url')).trim(),
        ref: String(values.get('ref')).trim() || undefined, main: String(values.get('main')).trim() || undefined })
      if (request.current !== id) return
      if (opened) close()
      else setError(t('links.cancelled'))
    } catch (error) { if (request.current === id) setError(error instanceof Error ? error.message : String(error)) }
    finally { if (request.current === id) { request.current = null; setBusy(false) } }
  }
  const link = (kind: 'local' | 'remote', value: string) => <div className="workspaceLinkCard">
    <label htmlFor={`workspace-link-${kind}`}>{t(kind === 'local' ? 'links.local' : 'links.remote')}</label>
    <p>{t(kind === 'local' ? 'links.localHint' : 'links.remoteHint')}</p>
    <div><input id={`workspace-link-${kind}`} readOnly value={value} onFocus={(event) => event.currentTarget.select()} />
      <button type="button" onClick={() => { void host.workspacePersistence?.copyWorkspaceText(value).catch((error: unknown) => setError(String(error))) }}>{t('links.copy')}</button></div>
  </div>
  return <div className="editorToolOverlay" role="presentation" onMouseDown={close}>
    <section ref={dialog} className="editorToolWindow workspaceLinks" role="dialog" aria-modal="true"
      aria-label={t(mode === 'open' ? 'links.openTitle' : 'links.shareTitle')} onMouseDown={(event) => event.stopPropagation()}>
      <header className="editorToolHeader"><span><IconLink size={18} stroke={1.7} /></span>
        <h2>{t(mode === 'open' ? 'links.openTitle' : 'links.shareTitle')}</h2>
        <button type="button" aria-label={t('common.close')} onClick={close}><IconX size={17} /></button></header>
      {mode === 'open' ? <form className="workspaceLinksBody" onSubmit={(event) => { void submit(event) }}>
        <p>{t('links.description')}</p>
        <label>{t('links.url')}<input name="url" type="url" required maxLength={4096} placeholder="https://github.com/owner/repository" disabled={busy} /></label>
        <label>{t('links.ref')}<input name="ref" maxLength={1024} disabled={busy} /></label>
        <label>{t('links.main')}<input name="main" maxLength={4096} placeholder="main.typ" disabled={busy} /></label>
        <p className="workspaceLinksHint">{t('links.mainHint')}</p>
        {busy && <p role="status">{progress ? t('links.progress', progress) : t('links.opening')}</p>}
        {error && <p role="alert" className="workspaceLinksError">{error}</p>}
        <footer><button type="button" onClick={close}>{t('links.cancel')}</button><button type="submit" disabled={busy}>{t('links.submit')}</button></footer>
      </form> : <div className="workspaceLinksBody">{links && <>{link('local', links.local)}{links.remote && link('remote', links.remote)}</>}
        {error && <p role="alert" className="workspaceLinksError">{error}</p>}</div>}
    </section>
  </div>
}
