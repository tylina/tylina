import { createBrowserPresenterAudience } from '@tylina/browser-host/presenter-audience'
import { translateBrowser as t } from '@tylina/browser-host'
import { mountPresenterWindow } from '@tylina/editor/presenter'
import './presenter.css'

const button = document.getElementById('audience-fullscreen') as HTMLButtonElement
const error = document.getElementById('audience-error')!
const audience = createBrowserPresenterAudience({
  onFullscreenChange(fullscreen) { button.hidden = fullscreen; button.textContent = t('presenterFullscreen') },
  onFullscreenRequired() { button.hidden = false; button.focus() },
  onError(value) { error.textContent = value instanceof Error ? value.message : String(value) }
})
button.textContent = t('presenterFullscreen')
button.onclick = () => { void audience.toggleFullscreen() }
const view = mountPresenterWindow(document.getElementById('root')!, audience.api)
const dispose = () => { view.dispose(); audience.dispose() }
window.addEventListener('pagehide', dispose, { once: true })
if (import.meta.hot) import.meta.hot.dispose(dispose)
