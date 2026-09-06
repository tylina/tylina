import { createBrowserHost } from '@tylina/browser-host'
import { mountEditorWindow } from '@tylina/editor'
import { readHostRuntime } from './runtime'
import { mountToolbar } from './toolbar'
import { mountWorkspaceRouter } from './workspace-router'
import helpAssets from 'virtual:tylina-help'
import './web.css'

const root = document.getElementById('root')!
const notice = document.getElementById('web-notice')!
let persistenceFailure = false
function showError(error: unknown, context?: 'workspace-persistence') {
  persistenceFailure = context === 'workspace-persistence'
  const message = document.createElement('span')
  message.textContent = error instanceof Error ? error.message : String(error)
  const dismiss = document.createElement('button')
  dismiss.type = 'button'
  dismiss.textContent = '×'
  dismiss.setAttribute('aria-label', document.documentElement.lang.startsWith('zh') ? '关闭' : 'Dismiss')
  dismiss.onclick = () => { notice.hidden = true }
  notice.replaceChildren(message, dismiss)
  notice.hidden = false
}

try {
  const browser = await createBrowserHost({ ...await readHostRuntime(showError), helpAssets, onError: showError })
  browser.host.chrome = 'host'
  const editor = mountEditorWindow(root, browser.host)
  const disposeRouter = mountWorkspaceRouter(browser, showError)
  const disposeToolbar = mountToolbar(document.getElementById('web-toolbar')!, browser, showError)
  const disposeNotice = browser.lifecycle.subscribe(() => {
    if (persistenceFailure && browser.lifecycle.isReady() && !browser.lifecycle.hasPendingChanges()) {
      notice.hidden = true
      persistenceFailure = false
    }
  })
  if (import.meta.hot) import.meta.hot.dispose(() => {
    disposeNotice(); disposeRouter(); disposeToolbar(); editor.dispose(); browser.dispose()
  })
} catch (error) {
  root.replaceChildren()
  showError(error)
  const retry = document.createElement('button')
  retry.textContent = 'Retry opening Tylina'
  retry.onclick = () => location.reload()
  root.append(retry)
}
