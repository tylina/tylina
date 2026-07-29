import { gfm, gfmHtml } from 'micromark-extension-gfm'
import { micromark } from 'micromark'
import {
  memo,
  useMemo,
  type JSX,
  type MouseEvent as ReactMouseEvent
} from 'react'

export const WorkspaceAgentMarkdown = memo(function WorkspaceAgentMarkdown({
  text,
  streaming = false
}: {
  text: string
  streaming?: boolean
}): JSX.Element {
  const html = useMemo(
    () => streaming ? null : renderWorkspaceAgentMarkdown(text),
    [streaming, text]
  )

  if (html === null) {
    return (
      <div className="workspaceAgentMarkdown" data-streaming="true">
        <p>{text}</p>
      </div>
    )
  }

  return (
    <div
      className="workspaceAgentMarkdown"
      dangerouslySetInnerHTML={{ __html: html }}
      onClick={handleMarkdownLinkClick}
    />
  )
})

export function renderWorkspaceAgentMarkdown(markdown: string): string {
  return micromark(markdown, {
    allowDangerousHtml: false,
    allowDangerousProtocol: false,
    extensions: [gfm()],
    htmlExtensions: [gfmHtml()]
  })
}

function handleMarkdownLinkClick(
  event: ReactMouseEvent<HTMLDivElement>
): void {
  const target = event.target
  if (!(target instanceof Element)) return
  const anchor = target.closest('a')
  if (!anchor || !event.currentTarget.contains(anchor)) return

  event.preventDefault()
  const href = anchor.getAttribute('href')
  if (!href || href.startsWith('/') || href.startsWith('#')) return

  let url: URL
  try {
    url = new URL(href)
  } catch {
    return
  }
  if (!['https:', 'http:', 'mailto:'].includes(url.protocol)) return
  window.open(url.href, '_blank', 'noopener,noreferrer')
}
