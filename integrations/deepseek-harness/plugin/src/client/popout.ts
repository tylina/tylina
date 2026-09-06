import type { Translate } from './locale'

export interface ProjectSelection { sessionId: string; project: string }
export interface ProjectWindow { focus(): void; dispose(): void }

/** The new window owns its iframe and connections; the launcher never transfers a live iframe across documents. */
export function createProjectWindow(options: {
  project: ProjectSelection; t: Translate; release(): Promise<void>; restore(): void; chat(): void
}): ProjectWindow {
  // Reserve the window synchronously in the click, before the asynchronous save guard.
  const token = crypto.randomUUID()
  const popup = window.open('about:blank', `tylina-${token}`, 'popup,width=1200,height=900')
  if (!popup) throw new Error(options.t('blocked'))
  popup.document.title = 'Tylina'
  popup.document.body.textContent = options.t('loading')
  let released = false, disposed = false
  const dispose = () => {
    disposed = true; clearInterval(timer); window.removeEventListener('message', message)
  }
  const restore = () => { if (disposed) return; dispose(); options.restore() }
  const message = (event: MessageEvent) => {
    if (event.origin !== location.origin || event.source !== popup || event.data?.token !== token) return
    if (event.data.kind === 'tylina/canDock') popup.postMessage({ kind: 'tylina/canDock', token }, location.origin)
    if (event.data.kind === 'tylina/dock') { restore(); popup.postMessage({ kind: 'tylina/docked', token }, location.origin) }
    if (event.data.kind === 'tylina/chat') {
      options.chat(); window.focus(); popup.postMessage({ kind: 'tylina/chat', token }, location.origin)
    }
  }
  window.addEventListener('message', message)
  const timer = setInterval(() => { if (released && popup.closed) restore() }, 400)
  void options.release().then(() => {
    released = true
    if (popup.closed) { restore(); return }
    const url = new URL('/tylina/project-window.html', location.href)
    url.searchParams.set('session', options.project.sessionId)
    url.searchParams.set('project', options.project.project)
    url.searchParams.set('bridge', token)
    url.searchParams.set('locale', options.t('open') === 'Open Tylina' ? 'en' : 'zh')
    popup.location.replace(url.href)
  }).catch(() => { dispose(); popup.close() })
  return { focus: () => popup.focus(), dispose }
}
