import { useEffect, useState } from 'react'
import IconLayoutGrid from '@tabler/icons-react/dist/esm/icons/IconLayoutGrid.mjs'
import IconSparkles from '@tabler/icons-react/dist/esm/icons/IconSparkles.mjs'
import type { AppLocale } from '@tylina/editor-host/locale'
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
  return <aside className="gettingStarted" aria-label={zh ? '快速开始' : 'Quick start'}>
    <div className="gettingStartedIntro">
      <strong>{zh ? '欢迎使用 Tylina' : 'Welcome to Tylina'}</strong>
      <p>{zh ? '直接开始写，或试试这些功能。' : 'Start writing, or explore what you can do.'}</p>
    </div>
    <div className="gettingStartedActions">
      {onTemplates ? <button type="button" onClick={onTemplates}>
        <IconLayoutGrid size={20} stroke={1.5} aria-hidden="true" />
        <span><strong>{zh ? '浏览模板库' : 'Browse templates'}</strong>
          <small>{zh ? '论文、报告、幻灯片，轻松开始。' : 'A head start for papers, reports and slides.'}</small></span>
      </button> : null}
      {onAgent ? <button type="button" onClick={onAgent}>
        <IconSparkles size={20} stroke={1.5} aria-hidden="true" />
        <span><strong>{zh ? '打开 AI 助手' : 'Open AI assistant'}</strong>
          <small>{zh ? '连接助手，一起写作、修改和排版。' : 'Connect an assistant to write, revise and format.'}</small></span>
      </button> : null}
    </div>
    <button className="gettingStartedAcknowledge" type="button" onClick={(event) => {
      try { localStorage.setItem(acknowledgementKey, 'true') } catch { /* Dismiss for this window when storage is unavailable. */ }
      event.currentTarget.closest('main')?.querySelector<HTMLElement>('[data-testid="document-input-bridge"]')?.focus({ preventScroll: true })
      setAcknowledged(true)
    }}>{zh ? '知道了，不再提示' : 'Got it, don’t show again'}</button>
  </aside>
}
