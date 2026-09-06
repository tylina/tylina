import { useRef, type MouseEvent } from 'react'
import { type createBrowserHost, translateBrowser as t } from '@tylina/browser-host'
import { HELP_EXTERNAL_URLS } from '@tylina/editor-host/help-documents'
import brand from '../../../packages/editor/assets/brand/app.svg?url'

type Browser = Awaited<ReturnType<typeof createBrowserHost>>

export function Brand({ browser, onError }: { browser: Browser; onError(error: unknown): void }) {
  const navigating = useRef(false)
  const embedded = browser.host.workspaceNavigation === false
  const leave = async () => {
    if (navigating.current) return
    navigating.current = true
    try {
      const { lifecycle } = browser
      // An edit may arrive while the previous save is awaiting IndexedDB.
      for (let attempt = 0; attempt < 8; attempt++) {
        if (lifecycle.isReady() && !lifecycle.canChangeWorkspace()) break
        if (!await lifecycle.flush()) return
        if (lifecycle.isReady() && !lifecycle.canChangeWorkspace()) break
        if (lifecycle.hasPendingChanges()) continue
        window.location.assign(HELP_EXTERNAL_URLS.website)
        return
      }
      onError(new Error(t('finishEditBeforeLeave')))
    } finally { navigating.current = false }
  }
  const click = (event: MouseEvent<HTMLAnchorElement>) => {
    if (embedded || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    void leave().catch(onError)
  }
  return <a className="web-brand" href={HELP_EXTERNAL_URLS.website} aria-label={`Tylina — ${t('website')}`}
    title={`Tylina — ${t('website')}`} target={embedded ? '_blank' : undefined} rel={embedded ? 'noopener noreferrer' : undefined}
    onClick={click}><img src={brand} alt="" width="20" height="20" /><span>Tylina</span></a>
}
