import type { createBrowserHost } from '@tylina/browser-host'
import { parseWorkspaceAddress, writeWorkspaceAddress } from '@tylina/editor-host/workspace-address'
import { HELP_DOCUMENTS } from '@tylina/editor-host/help-documents'

export function mountWorkspaceRouter(browser: Awaited<ReturnType<typeof createBrowserHost>>, onError: (error: unknown) => void) {
  const links = browser.links
  if (!links) return () => undefined
  const initial = new URL(location.href)
  links.setBase(initial)
  let started = false
  let disposed = false
  let navigating = false
  let sequence = 0
  let navigationGeneration = 0
  let accepted = initial.href
  let timer: ReturnType<typeof setTimeout> | undefined
  let first = true
  const sync = async () => {
    if (disposed || navigating || links.busy() || !browser.lifecycle.isReady()) return
    const request = ++sequence
    const address = await links.currentAddress(true)
    if (!address || request !== sequence || disposed || navigating) return
    const base = new URL(location.href)
    base.searchParams.delete('help'); base.searchParams.delete('help-locale')
    const next = writeWorkspaceAddress(base, address).href
    if (next === accepted && !first) return
    if (first) history.replaceState(null, '', next)
    else history.pushState(null, '', next)
    accepted = next
    first = false
  }
  const navigate = async (url: URL) => {
    const request = ++navigationGeneration
    navigating = true
    sequence++
    try {
      const helpId = url.searchParams.get('help')
      if (helpId !== null) {
        const document = HELP_DOCUMENTS.find((document) => document.id === helpId)
        if (!document || !browser.help) throw new Error('This Help document is unavailable')
        const locale = url.searchParams.get('help-locale')
        if (!await browser.help.open(document.id, locale === 'en' || locale === 'zh-CN' ? locale : undefined)) {
          throw new Error('The workspace stayed open because Help could not be opened')
        }
      } else {
        const address = parseWorkspaceAddress(url)
        if (address && !await links.openAddress(address)) throw new Error('The workspace stayed open because the navigation was cancelled or saving could not finish')
      }
      if (disposed || request !== navigationGeneration) return
      accepted = url.href
      first = true
    } catch (error) {
      if (disposed || request !== navigationGeneration) return
      history.replaceState(null, '', accepted)
      onError(error)
    } finally { if (!disposed && request === navigationGeneration) { navigating = false; schedule() } }
  }
  const schedule = () => {
    sequence++
    clearTimeout(timer)
    if (disposed || !browser.lifecycle.isReady()) return
    if (!started) {
      started = true
      void navigate(initial)
    } else timer = setTimeout(() => { void sync().catch(onError) }, 100)
  }
  const popstate = () => { void navigate(new URL(location.href)) }
  const stop = [browser.lifecycle.subscribe(schedule), browser.menus.subscribe(schedule)]
  window.addEventListener('popstate', popstate)
  schedule()
  return () => { disposed = true; sequence++; navigationGeneration++; clearTimeout(timer); stop.forEach((dispose) => dispose()); window.removeEventListener('popstate', popstate) }
}
