import { useEffect, useRef, useState, type FormEvent } from 'react'
import IconLink from '@tabler/icons-react/dist/esm/icons/IconLink.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import { useEditorHost } from '../app/editor-host'
import { useI18n } from '../app/locale'
import { useDialogFocus } from '../app/use-dialog-focus'
import { repositoryInputAddress, type RepositoryInputPlatform } from '@tylina/editor-host/repository-input'
import type { WorkspaceLinkOpenRequest } from '@tylina/editor-host/workspace-links'
import { RepositoryExamples } from './repository-examples'
import { RepositoryFields } from './repository-fields'
import { RepositoryAccount } from './repository-account'
import './links.css'

export function WorkspaceLinks() {
  const host = useEditorHost()
  const api = host?.workspaceLinks
  const { t } = useI18n()
  const [mode, setMode] = useState<'open' | 'share' | null>(null)
  const [error, setError] = useState('')
  const [platform, setPlatform] = useState<RepositoryInputPlatform>('link')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<{ completed: number; total: number } | null>(null)
  const [backgroundProgress, setBackgroundProgress] = useState<{ id: string; completed: number; total: number } | null>(null)
  const [links, setLinks] = useState<{ local: string; remote?: string } | null>(null)
  const request = useRef<string | null>(null)
  const lastTarget = useRef<Omit<WorkspaceLinkOpenRequest, 'id'> | null>(null)
  const dialog = useRef<HTMLElement>(null)
  const close = () => { if (request.current) api?.cancel(request.current); request.current = null; setMode(null); setBusy(false) }
  useDialogFocus(mode !== null, dialog, close)
  useEffect(() => api?.onShow((next) => { setError(''); setProgress(null); setLinks(null); lastTarget.current = null; setPlatform('link'); setMode(next) }), [api])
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
  const open = async (target: Omit<WorkspaceLinkOpenRequest, 'id'>) => {
    if (request.current) return
    lastTarget.current = target
    const id = crypto.randomUUID()
    request.current = id
    setBusy(true); setError(''); setProgress(null)
    try {
      const opened = await api.open({ id, ...target })
      if (request.current !== id) return
      if (opened) close()
      else setError(t('links.cancelled'))
    } catch (error) { if (request.current === id) setError(error instanceof Error ? error.message : String(error)) }
    finally { if (request.current === id) { request.current = null; setBusy(false) } }
  }
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    try {
      const target = repositoryInputAddress(String(values.get('url')), String(values.get('platform')) as RepositoryInputPlatform, String(values.get('site') ?? 'https://gitlab.com'))
      void open({ ...target, directory: String(values.get('directory') ?? '').trim() || undefined, dependenciesOnly: values.has('dependenciesOnly'), ref: String(values.get('ref') ?? '').trim() || undefined,
        main: String(values.get('main') ?? '').trim() || undefined })
    } catch (error) { setError(error instanceof Error ? error.message : String(error)) }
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
      {mode === 'open' ? <form className="workspaceLinksBody workspaceLinksOpenForm" onSubmit={(event) => { void submit(event) }}>
        <div className="workspaceLinksScroll">
          <p className="workspaceLinksIntro">{t(api.storage === 'filesystem' ? 'links.desktopDescription' : 'links.description')}</p>
          <RepositoryFields storage={api.storage} busy={busy} onPlatform={setPlatform} />
          {busy && <p className="workspaceRepositoryProgress" role="status">{progress ? t('links.progress', progress) : t('links.opening')}</p>}
          {error && <div className="workspaceRepositoryFailure"><p role="alert" className="workspaceLinksError">{error}</p>
            {lastTarget.current && <button type="button" disabled={busy} onClick={() => { if (lastTarget.current) void open(lastTarget.current) }}>{t('links.retry')}</button>}
          </div>}
          {platform !== 'gitlab' && host.workspaceGit?.account && <RepositoryAccount api={host.workspaceGit} reveal={Boolean(error)} disabled={busy} />}
          <RepositoryExamples busy={busy} onOpen={(target) => { void open(target) }} />
        </div>
        <footer className="workspaceLinksActions"><button type="button" onClick={close}>{t('links.cancel')}</button><button type="submit" disabled={busy}>{t('links.submit')}</button></footer>
      </form> : <div className="workspaceLinksBody">{links && <>{link('local', links.local)}{links.remote && link('remote', links.remote)}</>}
        {error && <p role="alert" className="workspaceLinksError">{error}</p>}</div>}
    </section>
  </div>
}
