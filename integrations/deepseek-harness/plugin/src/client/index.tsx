import { useRef, useState } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'

const en = { open: 'Open Tylina', close: 'Close editor', title: 'Tylina', tab: 'Open in a new tab' }
const zh: typeof en = { open: '打开 Tylina', close: '关闭编辑器', title: 'Tylina', tab: '在新标签页打开' }
declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap { tylina: keyof typeof en }
}
type Props = PropsRuntime<'sidebar.footer.action'> & PropsLocale<'tylina'>

function EditorAction({ wide, t }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [mounted, setMounted] = useState(false)
  return <>
    <button type="button" className="tylina-dsh-open" title={t('open')} aria-label={t('open')}
      onClick={() => { setMounted(true); dialog.current?.showModal() }}>
      <span aria-hidden="true">T</span>{wide && <span>{t('title')}</span>}
    </button>
    <dialog ref={dialog} className="tylina-dsh-dialog" aria-label={t('title')}>
      <div className="tylina-dsh-bar">
        <strong>{t('title')}</strong>
        <a href="/tylina/" target="_blank" rel="noopener noreferrer">{t('tab')}</a>
        <button type="button" onClick={() => dialog.current?.close()} aria-label={t('close')}>×</button>
      </div>
      {mounted && <iframe title={t('title')} src="/tylina/" allow="clipboard-read; clipboard-write; fullscreen" />}
    </dialog>
  </>
}

const css = `
.tylina-dsh-open { display:flex; align-items:center; gap:8px; border:0; border-radius:8px; padding:8px 12px;
  color:var(--dsw-alias-label-primary); background:transparent; cursor:pointer; font:inherit; }
.tylina-dsh-open:hover { background:var(--dsw-alias-bg-overlay); }
.tylina-dsh-dialog { width:calc(100vw - 40px); height:calc(100dvh - 40px); max-width:none; max-height:none;
  padding:0; border:1px solid var(--dsw-alias-border-l2); border-radius:12px; overflow:hidden;
  color:var(--dsw-alias-label-primary); background:var(--dsw-alias-bg-base); }
.tylina-dsh-dialog::backdrop { background:var(--dsw-alias-bg-mask-1); }
.tylina-dsh-bar { height:34px; display:flex; align-items:center; gap:16px; padding:0 12px;
  border-bottom:1px solid var(--dsw-alias-border-l2); font:inherit; font-size:12px; }
.tylina-dsh-bar a { margin-left:auto; color:inherit; text-decoration:none; }
.tylina-dsh-bar button { border:0; background:transparent; color:inherit; cursor:pointer; font-size:20px; }
.tylina-dsh-dialog iframe { display:block; width:100%; height:calc(100% - 35px); border:0; }
@media(max-width:600px) { .tylina-dsh-dialog { width:100vw; height:100dvh; border:0; border-radius:0; } }
`

export const inject = ['slots', 'locale']
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.locale.register('tylina', { en, zh }))
  ctx.effect(() => {
    const style = document.createElement('style'); style.textContent = css
    document.head.append(style); return () => style.remove()
  })
  ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register(
    { name: 'sidebar.footer.action', id: 'tylina', locale: 'tylina' }, EditorAction
  ))
}
