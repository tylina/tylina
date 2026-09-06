import { createRoot } from 'react-dom/client'
import IconDatabaseOff from '@tabler/icons-react/dist/esm/icons/IconDatabaseOff.mjs'
import IconAlertCircle from '@tabler/icons-react/dist/esm/icons/IconAlertCircle.mjs'
import IconRefresh from '@tabler/icons-react/dist/esm/icons/IconRefresh.mjs'
import { BrowserStorageError, translateBrowser as t } from '@tylina/browser-host'
import { normalizeLocalePreference, resolveAppLocale } from '@tylina/editor-host/locale'

export function prepareStartupLocale() {
  let preference = null
  try { preference = normalizeLocalePreference(localStorage.getItem('tylina.locale')) } catch { /* Site storage may be denied. */ }
  document.documentElement.lang = resolveAppLocale(preference ?? 'system', navigator.language)
}

export function mountStartupRecovery(container: HTMLElement, error: unknown, retry: () => void) {
  const root = createRoot(container)
  const storage = error instanceof BrowserStorageError
  const Icon = storage ? IconDatabaseOff : IconAlertCircle
  root.render(<section className="web-startup" role="region" aria-label={t('openTylina')}>
    <div className="web-startup-content">
      <Icon size={28} stroke={1.3} aria-hidden="true" />
      <h1>{t('startupFailure')}</h1>
      <p>{storage ? error.message : t('startupGeneric')}</p>
      {storage ? <p>{t('startupPreserved')}</p> : null}
      <button type="button" autoFocus onClick={retry}><IconRefresh size={15} aria-hidden="true" />{t('retry')}</button>
      {!storage ? <details><summary>{t('errorDetails')}</summary><p>{error instanceof Error ? error.message : String(error)}</p></details> : null}
    </div>
  </section>)
  return () => root.unmount()
}
