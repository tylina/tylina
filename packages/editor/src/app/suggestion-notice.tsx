import type { HTMLAttributes, ReactNode } from 'react'
import '../styles/suggestion-notice.css'

export function SuggestionNotices({ children }: { children: ReactNode }) {
  return <div className="suggestionNoticeStack">{children}</div>
}

/** The original Slides Mode floating notice, shared without changing its visual layout. */
export function SuggestionNotice({ as: Element = 'div', icon, message, children, ...props }: {
  as?: 'aside' | 'div'
  icon: ReactNode
  message: string
  children: ReactNode
} & Omit<HTMLAttributes<HTMLElement>, 'children'>) {
  return <Element role="status" {...props} className="suggestionNotice">
    {icon}
    <span>{message}</span>
    <div className="suggestionNoticeActions">{children}</div>
  </Element>
}
