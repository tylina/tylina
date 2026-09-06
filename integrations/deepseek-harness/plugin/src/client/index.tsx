import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import { openHarnessDocument, prepareHarnessProject, type HarnessDocument } from './document'
import { css } from './styles'

const en = { open: 'Open Tylina', close: 'Hide editor', title: 'Tylina', drafts: 'Browser drafts',
  session: 'Harness session', directory: 'Project subdirectory (optional)', choose: 'Choose a document project',
  hint: 'Edit files in this session’s working directory. Choose a subdirectory for a project in a larger repository.',
  submit: 'Open project', change: 'Change project', chat: 'Return to this conversation', retry: 'Reconnect Agent tools',
  loading: 'Opening project…', noSession: 'Create or select a Harness session to open its document project.',
  create: 'New Harness session', cancel: 'Cancel', saveFailed: 'Resolve the current document’s save issue before switching projects.',
  dismiss: 'Dismiss message' }
const zh: typeof en = { open: '打开 Tylina', close: '隐藏编辑器', title: 'Tylina', drafts: '浏览器草稿',
  session: 'Harness 会话', directory: '项目子目录（可选）', choose: '选择文档项目',
  hint: '编辑此会话工作目录中的文件。仓库较大时，可以选择其中的文档项目子目录。',
  submit: '打开项目', change: '切换项目', chat: '返回此会话', retry: '重新连接 Agent 工具', loading: '正在打开项目…',
  noSession: '先创建或选择一个 Harness 会话，再打开其文档项目。', create: '新建 Harness 会话', cancel: '取消',
  saveFailed: '请先处理当前文档的保存问题，再切换项目。', dismiss: '关闭提示' }
declare module '@deepseek-ai/dsh-client-ui-slots' { interface LocaleNamespaceMap { tylina: keyof typeof en } }
type Props = PropsRuntime<'sidebar.footer.action'> & PropsLocale<'tylina'> & { ctx: Context }
interface Project { sessionId: SessionId; project: string }

function EditorAction({ ctx, wide, t }: Props) {
  const dialog = useRef<HTMLDialogElement>(null), container = useRef<HTMLDivElement>(null)
  const document = useRef<HarnessDocument | undefined>(undefined)
  const alive = useRef(true), opening = useRef(false)
  const sessions = useSyncExternalStore(ctx.sessions.list.subscribe, ctx.sessions.list.getSnapshot)
  const [selection, setSelection] = useState<Project | undefined>()
  const [selectedId, setSelectedId] = useState<SessionId | ''>('')
  const [project, setProject] = useState('')
  const [changing, setChanging] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  useEffect(() => { alive.current = true; return () => { alive.current = false; document.current?.dispose() } }, [])
  const report = (error: Error) => { if (alive.current) setError(error.message) }
  const show = () => {
    if (!selection) setSelectedId(sessions.current ?? sessions.ids[0] ?? '')
    dialog.current?.showModal()
  }
  const open = async () => {
    if (opening.current || !container.current || !selectedId || !sessions.byId[selectedId]) return
    opening.current = true; setBusy(true); setError(undefined)
    try {
      if (document.current && !await document.current.editor.save()) throw new Error(t('saveFailed'))
      const next = { sessionId: selectedId, project: project.trim() }
      const prepared = await prepareHarnessProject(next)
      if (!alive.current) return
      document.current?.dispose(); document.current = undefined; setSelection(undefined)
      const editor = await openHarnessDocument(container.current, { ...next, prepared, onError: report,
        onOpenAgent() {
          if (!alive.current || !ctx.sessions.list.getSnapshot().byId[next.sessionId]) throw new Error(t('noSession'))
          ctx.sessions.open(next.sessionId)
          dialog.current?.close()
        }
      })
      if (!alive.current) { editor.dispose(); return }
      document.current = editor; setSelection(next); setChanging(false)
    } catch (error) { report(error instanceof Error ? error : new Error(String(error))) }
    finally { opening.current = false; if (alive.current) setBusy(false) }
  }
  return <>
    <button type="button" className="tylina-dsh-open" title={t('open')} aria-label={t('open')} onClick={show}>
      <span aria-hidden="true">T</span>{wide && <span>{t('title')}</span>}
    </button>
    <dialog ref={dialog} className="tylina-dsh-dialog" aria-label={t('title')}>
      <div className="tylina-dsh-bar">
        <strong>{t('title')}</strong>
        <span className="tylina-dsh-session" title={selection && sessions.byId[selection.sessionId]?.cwd}>
          {selection && (sessions.byId[selection.sessionId]?.displayTitle ?? selection.sessionId)}
        </span>
        {selection && <>
          <button type="button" onClick={() => { setSelectedId(selection.sessionId); setProject(selection.project); setChanging(true) }}>{t('change')}</button>
          <button type="button" onClick={() => { void document.current?.reconnectTools().catch(report) }}>{t('retry')}</button>
          <button type="button" onClick={() => { ctx.sessions.open(selection.sessionId); dialog.current?.close() }}>{t('chat')}</button>
        </>}
        <button type="button" className="tylina-dsh-hide" onClick={() => dialog.current?.close()} aria-label={t('close')}>×</button>
      </div>
      {error && <div className="tylina-dsh-error" role="alert"><span>{error}</span>
        <button type="button" aria-label={t('dismiss')} onClick={() => setError(undefined)}>×</button></div>}
      {changing && <form className="tylina-dsh-project" onSubmit={(event) => { event.preventDefault(); void open() }}>
        <img src="/tylina/favicon.svg" width="42" height="42" alt="" />
        <h2>{t('choose')}</h2><p>{t('hint')}</p>
        {sessions.ids.length ? <>
          <label>{t('session')}<select value={selectedId} disabled={busy} onChange={(event) => setSelectedId(event.target.value as SessionId)}>
            <option value="" disabled>{t('session')}</option>
            {sessions.ids.map((id) => <option key={id} value={id}>{sessions.byId[id]?.displayTitle ?? id}</option>)}
          </select></label>
          <div className="tylina-dsh-directory">{selectedId && sessions.byId[selectedId]?.cwd}</div>
          <label>{t('directory')}<input value={project} disabled={busy} placeholder="papers/report" spellCheck={false}
            onChange={(event) => setProject(event.target.value)} /></label>
          <div className="tylina-dsh-project-actions">
            {selection && <button type="button" disabled={busy} onClick={() => setChanging(false)}>{t('cancel')}</button>}
            <button type="submit" disabled={busy || !selectedId}>{busy ? t('loading') : t('submit')}</button>
          </div>
        </> : <><p>{t('noSession')}</p><button type="button" onClick={() => {
          void ctx.sessions.create({}).then((id) => setSelectedId(id)).catch(report)
        }}>{t('create')}</button></>}
        <a href="/tylina/" target="_blank" rel="noopener noreferrer">{t('drafts')}</a>
      </form>}
      <div ref={container} className="tylina-dsh-editor" hidden={changing} />
    </dialog>
  </>
}

export const inject = ['slots', 'locale', 'sessions']
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.locale.register('tylina', { en, zh }))
  ctx.effect(() => {
    const style = document.createElement('style'); style.textContent = css
    document.head.append(style); return () => style.remove()
  })
  ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register(
    { name: 'sidebar.footer.action', id: 'tylina', locale: 'tylina' }, (props) => <EditorAction {...props} ctx={ctx} />
  ))
}
