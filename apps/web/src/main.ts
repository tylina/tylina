import { createBrowserHost, translateBrowser } from '@tylina/browser-host'
import { mountEditorWindow } from '@tylina/editor'
import { readHostRuntime } from './runtime'
import { mountToolbar } from './toolbar'
import { mountWorkspaceRouter } from './workspace-router'
import helpAssets from 'virtual:tylina-help'
import './web.css'
import { mountStartupRecovery, prepareStartupLocale } from './startup'
import manifest from '../package.json'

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

prepareStartupLocale()
let opening = false
let disposeRecovery: (() => void) | undefined
let cleanup: (() => void) | undefined
async function openEditor() {
  if (opening) return
  opening = true
  disposeRecovery?.(); disposeRecovery = undefined
  notice.hidden = true
  const loading = document.createElement('p')
  loading.className = 'web-loading'
  loading.textContent = translateBrowser('opening')
  root.replaceChildren(loading)
  const owned: (() => void)[] = []
  try {
    const options = await readHostRuntime(showError)
    if (options.runtime) owned.push(() => {
      options.runtime!.compiler.dispose(); options.runtime!.sourceCommands.dispose(); options.runtime!.languageService.dispose()
    })
    const browser = await createBrowserHost({
      ...options,
      applicationVersion: manifest.version,
      coreSkillUpdates: import.meta.env.PROD,
      helpAssets,
      onError: showError
    })
    // A successful host owns these runtimes from now on.
    if (options.runtime) owned.pop()
    owned.push(() => browser.dispose())
    owned.push(mountToolbar(document.getElementById('web-toolbar')!, browser, showError))
    const editor = mountEditorWindow(root, browser.host)
    owned.push(() => editor.dispose())
    owned.push(mountWorkspaceRouter(browser, showError))
    owned.push(browser.lifecycle.subscribe(() => {
      if (persistenceFailure && browser.lifecycle.isReady() && !browser.lifecycle.hasPendingChanges()) {
        notice.hidden = true
        persistenceFailure = false
      }
    }))
    cleanup = () => owned.reverse().forEach((dispose) => dispose())
  } catch (error) {
    owned.reverse().forEach((dispose) => dispose())
    root.replaceChildren()
    disposeRecovery = mountStartupRecovery(root, error, () => { void openEditor() })
  } finally { opening = false }
}
void openEditor()
if (import.meta.hot) import.meta.hot.dispose(() => { disposeRecovery?.(); cleanup?.() })
