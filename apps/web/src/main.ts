import { createBrowserHost } from '@tylina/browser-host'
import { mountEditorWindow } from '@tylina/editor'
import { readHostRuntime } from './runtime'
import { mountToolbar } from './toolbar'
import './web.css'

const root = document.getElementById('root')!
const notice = document.getElementById('web-notice')!
function showError(error: unknown) {
  notice.textContent = error instanceof Error ? error.message : String(error)
  notice.hidden = false
}

try {
  const browser = await createBrowserHost({ ...await readHostRuntime(showError), onError: showError })
  browser.host.chrome = 'host'
  const editor = mountEditorWindow(root, browser.host)
  const disposeToolbar = mountToolbar(document.getElementById('web-toolbar')!, browser, showError)
  const disposeNotice = browser.lifecycle.subscribe(() => {
    if (browser.lifecycle.isReady() && !browser.lifecycle.hasPendingChanges()) notice.hidden = true
  })
  if (import.meta.hot) import.meta.hot.dispose(() => {
    disposeNotice(); disposeToolbar(); editor.dispose(); browser.dispose()
  })
} catch (error) {
  root.replaceChildren()
  showError(error)
  const retry = document.createElement('button')
  retry.textContent = 'Retry opening Tylina'
  retry.onclick = () => location.reload()
  root.append(retry)
}
