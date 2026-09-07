import { useEffect, useState } from 'react'
import IconLayoutGrid from '@tabler/icons-react/dist/esm/icons/IconLayoutGrid.mjs'
import IconSparkles from '@tabler/icons-react/dist/esm/icons/IconSparkles.mjs'
import type { AppLocale } from '@tylina/editor-host/locale'
import '../styles/suggestion-notice.css'
import './getting-started.css'

const acknowledgementKey = 'tylina.getting-started.acknowledged'
function isAcknowledged(): boolean {
  try { return localStorage.getItem(acknowledgementKey) === 'true' }
  catch { return false }
}

/** Learning actions never acknowledge the introduction on the user's behalf. */
export function GettingStarted({ locale, onTemplates, onAgent }: {
  locale: AppLocale
  onTemplates?: () => void
  onAgent?: () => void
}) {
  const [acknowledged, setAcknowledged] = useState(isAcknowledged)
  useEffect(() => {
    const synchronize = (event: StorageEvent) => {
      if (event.key === acknowledgementKey || event.key === null) setAcknowledged(isAcknowledged())
    }
    window.addEventListener('storage', synchronize)
    return () => window.removeEventListener('storage', synchronize)
  }, [])
  if (acknowledged || (!onTemplates && !onAgent)) return null
  const zh = locale === 'zh-CN'
  return <aside className="editorSuggestion gettingStarted" aria-label={zh ? '快速开始' : 'Quick start'}>
    <span className="gettingStartedMessage">{zh ? '从模板开始，或让 AI 帮你写作。' : 'Start with a template, or write with AI.'}</span>
    <div className="editorSuggestionActions">
      {onTemplates ? <button type="button" onClick={onTemplates}>
        <IconLayoutGrid size={15} stroke={1.6} aria-hidden="true" />
        {zh ? '浏览模板库' : 'Browse templates'}
      </button> : null}
      {onAgent ? <button type="button" onClick={onAgent}>
        <IconSparkles size={15} stroke={1.6} aria-hidden="true" />
        {zh ? '打开 AI 助手' : 'Open AI assistant'}
      </button> : null}
      <button className="gettingStartedAcknowledge" type="button" title={zh ? '不再显示此提示' : 'Don’t show this again'} onClick={(event) => {
        try { localStorage.setItem(acknowledgementKey, 'true') } catch { /* Dismiss for this window when storage is unavailable. */ }
        event.currentTarget.closest('main')?.querySelector<HTMLElement>('[data-testid="document-input-bridge"]')?.focus({ preventScroll: true })
        setAcknowledged(true)
      }}>{zh ? '知道了' : 'Got it'}</button>
    </div>
  </aside>
}
