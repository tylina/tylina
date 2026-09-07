import { useEffect, useState } from 'react'
import IconSparkles from '@tabler/icons-react/dist/esm/icons/IconSparkles.mjs'
import type { AppLocale } from '@tylina/editor-host/locale'
import { SuggestionNotice } from './suggestion-notice'

const acknowledgementKey = 'tylina.getting-started.acknowledged'
function isAcknowledged(): boolean {
  try { return localStorage.getItem(acknowledgementKey) === 'true' }
  catch { return false }
}

/** Learning actions never acknowledge the introduction on the user's behalf. */
export function GettingStarted({ locale, onWorkspace, onTemplates, onAgent }: {
  locale: AppLocale
  onWorkspace?: () => void
  onTemplates?: () => void
  onAgent?: () => void
}) {
  const [acknowledged, setAcknowledged] = useState(isAcknowledged)
  const [expired, setExpired] = useState(false)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  useEffect(() => {
    if (acknowledged || expired || hovered || focused) return
    const timer = window.setTimeout(() => setExpired(true), 20_000)
    return () => window.clearTimeout(timer)
  }, [acknowledged, expired, hovered, focused])
  useEffect(() => {
    const synchronize = (event: StorageEvent) => {
      if (event.key === acknowledgementKey || event.key === null) setAcknowledged(isAcknowledged())
    }
    window.addEventListener('storage', synchronize)
    return () => window.removeEventListener('storage', synchronize)
  }, [])
  if (acknowledged || expired || (!onWorkspace && !onTemplates && !onAgent)) return null
  const zh = locale === 'zh-CN'
  return <SuggestionNotice as="aside" role="complementary" aria-label={zh ? '快速开始' : 'Quick start'}
    onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
    onFocus={() => setFocused(true)} onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false)
    }}
    icon={<IconSparkles size={17} stroke={1.8} aria-hidden="true" />}
    message={zh ? '从这里开始。' : 'Get started.'}>
      {onTemplates ? <button type="button" data-primary onClick={onTemplates}>
        {zh ? '浏览模板库' : 'Browse templates'}
      </button> : null}
      {onAgent ? <button type="button" onClick={onAgent}>
        {zh ? '打开 AI 助手' : 'Open AI assistant'}
      </button> : null}
      {onWorkspace ? <button type="button" onClick={onWorkspace}>
        {zh ? '打开工作区' : 'Open workspaces'}
      </button> : null}
      <button type="button" title={zh ? '不再显示此提示' : 'Don’t show this again'} onClick={(event) => {
        try { localStorage.setItem(acknowledgementKey, 'true') } catch { /* Dismiss for this window when storage is unavailable. */ }
        event.currentTarget.closest('main')?.querySelector<HTMLElement>('[data-testid="document-input-bridge"]')?.focus({ preventScroll: true })
        setAcknowledged(true)
      }}>{zh ? '知道了' : 'Got it'}</button>
  </SuggestionNotice>
}
