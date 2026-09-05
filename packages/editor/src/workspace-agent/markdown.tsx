import IconCode from '@tabler/icons-react/dist/esm/icons/IconCode.mjs'
import IconExternalLink from '@tabler/icons-react/dist/esm/icons/IconExternalLink.mjs'
import IconFolderSearch from '@tabler/icons-react/dist/esm/icons/IconFolderSearch.mjs'
import IconLink from '@tabler/icons-react/dist/esm/icons/IconLink.mjs'
import { gfm, gfmHtml } from 'micromark-extension-gfm'
import { fromHtml } from 'hast-util-from-html'
import { toHtml } from 'hast-util-to-html'
import { micromark } from 'micromark'
import type { Element as HastElement, Root as HastRoot } from 'hast'
import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
  type MouseEvent as ReactMouseEvent
} from 'react'
import { createPortal } from 'react-dom'

import { isAbsoluteWorkspacePath } from '@tylina/editor-host/workspace-path'
import { useI18n } from '../app/locale'
import {
  resolveWorkspaceAgentLinkTarget,
  type WorkspaceAgentLinkNavigation,
  type WorkspaceAgentLinkTarget
} from './link-navigation'

interface WorkspaceAgentLinkPopoverState {
  href: string
  label: string
  target: WorkspaceAgentLinkTarget
  anchorIndex: number
  anchorLeft: number
  anchorTop: number
  anchorBottom: number
  left: number
  top: number
}

const MAX_RENDERED_MARKDOWN_LENGTH = 16 * 1024
const RENDERED_MARKDOWN_HEAD_LENGTH = 2 * 1024

export const WorkspaceAgentMarkdown = memo(function WorkspaceAgentMarkdown({
  text,
  streaming = false,
  renderingActive = true,
  linkNavigation
}: {
  text: string
  streaming?: boolean
  renderingActive?: boolean
  linkNavigation?: WorkspaceAgentLinkNavigation
}): JSX.Element {
  const { t } = useI18n()
  const renderedText = useStreamingMarkdownText({
    text,
    streaming,
    renderingActive
  })
  const markdownWindow = useMemo(
    () => createRenderedMarkdownWindow(renderedText),
    [renderedText]
  )
  const html = useMemo(
    () => renderWorkspaceAgentMarkdownWindow(
      markdownWindow,
      t('agent.longResponseOmitted', {
        count: markdownWindow.omittedCharacters
      })
    ),
    [markdownWindow, t]
  )
  const innerHtml = useMemo(() => ({ __html: html }), [html])
  const [linkPopover, setLinkPopover] =
    useState<WorkspaceAgentLinkPopoverState | null>(null)
  const popoverRef = useRef<HTMLDivElement | null>(null)
  const markdownRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => setLinkPopover(null), [markdownWindow])

  useEffect(() => {
    if (!linkPopover) return
    const dismissOutside = (event: PointerEvent): void => {
      const target = event.target
      if (
        target instanceof Node &&
        (
          popoverRef.current?.contains(target) ||
          (
            target instanceof Element &&
            target.closest('a') &&
            markdownRef.current?.contains(target)
          )
        )
      ) return
      setLinkPopover(null)
    }
    const dismissOnEscape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setLinkPopover(null)
    }
    const dismissOnViewportChange = (event: Event): void => {
      if (
        event.type === 'scroll' &&
        event.target instanceof Node &&
        popoverRef.current?.contains(event.target)
      ) return
      setLinkPopover(null)
    }
    window.addEventListener('pointerdown', dismissOutside, true)
    window.addEventListener('keydown', dismissOnEscape, true)
    window.addEventListener('resize', dismissOnViewportChange)
    window.addEventListener('scroll', dismissOnViewportChange, true)
    return () => {
      window.removeEventListener('pointerdown', dismissOutside, true)
      window.removeEventListener('keydown', dismissOnEscape, true)
      window.removeEventListener('resize', dismissOnViewportChange)
      window.removeEventListener('scroll', dismissOnViewportChange, true)
    }
  }, [linkPopover])

  useLayoutEffect(() => {
    if (!linkPopover || !popoverRef.current) return
    const popoverRect = popoverRef.current.getBoundingClientRect()
    const margin = 8
    const left = Math.min(
      Math.max(margin, linkPopover.anchorLeft),
      Math.max(margin, window.innerWidth - popoverRect.width - margin)
    )
    const preferredTop = linkPopover.anchorBottom + 6
    const top =
      preferredTop + popoverRect.height <= window.innerHeight - margin
        ? preferredTop
        : Math.max(
            margin,
            linkPopover.anchorTop - popoverRect.height - 6
          )
    if (left === linkPopover.left && top === linkPopover.top) return
    setLinkPopover((current) =>
      current ? { ...current, left, top } : current
    )
  }, [linkPopover])

  const openTarget = (target: WorkspaceAgentLinkTarget): void => {
    setLinkPopover(null)
    if (target.kind === 'external') {
      window.open(target.href, '_blank', 'noopener,noreferrer')
      return
    }
    if (target.entry.canOpenAsSource) {
      linkNavigation?.onOpenWorkspaceSource(target.entry.path)
      return
    }
    linkNavigation?.onLocateWorkspaceEntry(target.entry.path)
  }

  const handleLinkClick = (
    event: ReactMouseEvent<HTMLDivElement>
  ): void => {
    const target = event.target
    if (!(target instanceof Element)) return
    const anchor = target.closest<HTMLAnchorElement>('a')
    if (!anchor || !event.currentTarget.contains(anchor)) return

    const href = anchor.getAttribute('href')
    if (!href) return
    const resolved = resolveWorkspaceAgentLinkTarget({
      href,
      workspaceRootPath: linkNavigation?.workspaceRootPath ?? '/',
      runtimeRootPath: linkNavigation?.runtimeRootPath ?? null,
      entries: linkNavigation?.entries ?? []
    })
    if (!resolved) {
      event.preventDefault()
      return
    }

    event.preventDefault()
    if (event.metaKey || event.ctrlKey) {
      openTarget(resolved)
      return
    }

    const rect = anchor.getBoundingClientRect()
    const anchorIndex = Array.from(
      event.currentTarget.querySelectorAll('a')
    ).indexOf(anchor)
    const isCurrentAnchor =
      linkPopover?.anchorIndex === anchorIndex &&
      linkPopover.href === href
    setLinkPopover(
      isCurrentAnchor
        ? null
        : {
            href,
            label: anchor.textContent?.trim() || href,
            target: resolved,
            anchorIndex,
            anchorLeft: rect.left,
            anchorTop: rect.top,
            anchorBottom: rect.bottom,
            left: rect.left,
            top: rect.bottom + 6
          }
    )
  }

  return (
    <>
      <div
        ref={markdownRef}
        className="workspaceAgentMarkdown"
        data-streaming={streaming ? 'true' : undefined}
        data-source-length={text.length}
        data-truncated={
          markdownWindow.omittedCharacters > 0 ? 'true' : undefined
        }
        dangerouslySetInnerHTML={innerHtml}
        onClick={handleLinkClick}
      />
      {linkPopover
        ? createPortal(
            <div
              ref={popoverRef}
              className="workspaceAgentLinkPopover"
              role="dialog"
              aria-label={t('agent.linkAddress')}
              style={{
                '--workspace-agent-link-left': `${linkPopover.left}px`,
                '--workspace-agent-link-top': `${linkPopover.top}px`
              } as CSSProperties}
            >
              <div className="workspaceAgentLinkPopoverHeader">
                <span aria-hidden="true">
                  {linkPopover.target.kind === 'external'
                    ? <IconLink size={14} stroke={1.8} />
                    : <IconCode size={14} stroke={1.8} />}
                </span>
                <strong>{linkPopover.label}</strong>
              </div>
              <code>
                {linkPopover.target.kind === 'external'
                  ? linkPopover.target.href
                  : linkPopover.target.entry.relativePath}
              </code>
              {linkPopover.target.kind === 'workspace-entry' &&
              linkPopover.target.entry.canOpenAsMain ? (
                <small>{t('agent.typstLinkHint')}</small>
              ) : null}
              <div className="workspaceAgentLinkPopoverActions">
                {linkPopover.target.kind === 'workspace-entry' ? (
                  <button
                    type="button"
                    onClick={() => {
                      const target = linkPopover.target
                      if (target.kind !== 'workspace-entry') return
                      setLinkPopover(null)
                      linkNavigation?.onLocateWorkspaceEntry(
                        target.entry.path
                      )
                    }}
                  >
                    <IconFolderSearch size={14} stroke={1.8} aria-hidden="true" />
                    {t('agent.showInFiles')}
                  </button>
                ) : null}
                {linkPopover.target.kind === 'external' ||
                linkPopover.target.entry.canOpenAsSource ? (
                  <button
                    className="workspaceAgentLinkPopoverPrimary"
                    type="button"
                    onClick={() => openTarget(linkPopover.target)}
                  >
                    {linkPopover.target.kind === 'external'
                      ? <IconExternalLink size={14} stroke={1.8} aria-hidden="true" />
                      : <IconCode size={14} stroke={1.8} aria-hidden="true" />}
                    {linkPopover.target.kind === 'external'
                      ? t('agent.openLink')
                      : t('agent.openInSource')}
                  </button>
                ) : null}
              </div>
            </div>,
            document.body
          )
        : null}
    </>
  )
})

function useStreamingMarkdownText({
  text,
  streaming,
  renderingActive
}: {
  text: string
  streaming: boolean
  renderingActive: boolean
}): string {
  const [renderedText, setRenderedText] = useState(
    () => renderingActive ? text : ''
  )
  const latestTextRef = useRef(text)
  const renderedTextRef = useRef(renderedText)
  const lastRenderedAtRef = useRef(performance.now())
  const timeoutRef = useRef<number | null>(null)
  latestTextRef.current = text
  renderedTextRef.current = renderedText

  useEffect(() => {
    const clearScheduledRender = (): void => {
      if (timeoutRef.current === null) return
      window.clearTimeout(timeoutRef.current)
      timeoutRef.current = null
    }
    if (!renderingActive) {
      clearScheduledRender()
      return
    }
    if (!streaming) {
      clearScheduledRender()
      if (renderedTextRef.current !== text) {
        renderedTextRef.current = text
        lastRenderedAtRef.current = performance.now()
        setRenderedText(text)
      }
      return
    }
    if (
      renderedTextRef.current === text ||
      timeoutRef.current !== null
    ) {
      return
    }
    const interval = streamingMarkdownInterval(text.length)
    const elapsed = performance.now() - lastRenderedAtRef.current
    timeoutRef.current = window.setTimeout(() => {
      timeoutRef.current = null
      const latestText = latestTextRef.current
      renderedTextRef.current = latestText
      lastRenderedAtRef.current = performance.now()
      setRenderedText(latestText)
    }, Math.max(0, interval - elapsed))
  }, [renderingActive, streaming, text])

  useEffect(() => () => {
    if (timeoutRef.current !== null) {
      window.clearTimeout(timeoutRef.current)
    }
  }, [])
  return renderedText
}

function streamingMarkdownInterval(length: number): number {
  if (length <= 16 * 1024) return 50
  if (length <= 64 * 1024) return 100
  if (length <= 256 * 1024) return 200
  return 500
}

interface RenderedMarkdownWindow {
  head: string
  tail: string | null
  omittedCharacters: number
}

function createRenderedMarkdownWindow(
  markdown: string
): RenderedMarkdownWindow {
  if (markdown.length <= MAX_RENDERED_MARKDOWN_LENGTH) {
    return {
      head: markdown,
      tail: null,
      omittedCharacters: 0
    }
  }
  const headEnd = avoidSplitSurrogateAtEnd(
    markdown,
    RENDERED_MARKDOWN_HEAD_LENGTH
  )
  const requestedTailStart =
    markdown.length -
    (MAX_RENDERED_MARKDOWN_LENGTH - RENDERED_MARKDOWN_HEAD_LENGTH)
  const tailStart = avoidSplitSurrogateAtStart(markdown, requestedTailStart)
  return {
    head: markdown.slice(0, headEnd),
    tail: markdown.slice(tailStart),
    omittedCharacters: tailStart - headEnd
  }
}

function avoidSplitSurrogateAtEnd(text: string, end: number): number {
  if (
    end > 0 &&
    end < text.length &&
    isHighSurrogate(text.charCodeAt(end - 1)) &&
    isLowSurrogate(text.charCodeAt(end))
  ) {
    return end - 1
  }
  return end
}

function avoidSplitSurrogateAtStart(text: string, start: number): number {
  if (
    start > 0 &&
    start < text.length &&
    isHighSurrogate(text.charCodeAt(start - 1)) &&
    isLowSurrogate(text.charCodeAt(start))
  ) {
    return start + 1
  }
  return start
}

function isHighSurrogate(codeUnit: number): boolean {
  return codeUnit >= 0xd800 && codeUnit <= 0xdbff
}

function isLowSurrogate(codeUnit: number): boolean {
  return codeUnit >= 0xdc00 && codeUnit <= 0xdfff
}

function renderWorkspaceAgentMarkdownWindow(
  window: RenderedMarkdownWindow,
  omissionLabel: string
): string {
  const head = renderWorkspaceAgentMarkdown(window.head)
  if (window.tail === null) return head
  const omission = toHtml({
    type: 'element',
    tagName: 'p',
    properties: {
      className: ['workspaceAgentMarkdownOmission'],
      role: 'note'
    },
    children: [{ type: 'text', value: omissionLabel }]
  })
  return `${head}${omission}${renderWorkspaceAgentMarkdown(window.tail)}`
}

export function renderWorkspaceAgentMarkdown(markdown: string): string {
  const html = micromark(markdown, {
    allowDangerousHtml: false,
    allowDangerousProtocol: true,
    extensions: [gfm()],
    htmlExtensions: [gfmHtml()]
  })
  const tree = fromHtml(html, { fragment: true })
  sanitizeWorkspaceAgentMarkdownLinks(tree)
  return toHtml(tree)
}

function sanitizeWorkspaceAgentMarkdownLinks(root: HastRoot): void {
  const visit = (node: HastRoot | HastElement): void => {
    if (node.type === 'element') {
      if (node.tagName === 'a') {
        const href = node.properties.href
        if (typeof href !== 'string' || !isSafeMarkdownLinkHref(href)) {
          delete node.properties.href
        }
      }
      if (node.tagName === 'img') {
        const src = node.properties.src
        if (typeof src !== 'string' || !isSafeMarkdownImageSource(src)) {
          delete node.properties.src
        }
      }
    }
    for (const child of node.children) {
      if (child.type === 'element') visit(child)
    }
  }
  visit(root)
}

function isSafeMarkdownLinkHref(href: string): boolean {
  if (isAbsoluteWorkspacePath(href)) return true
  try {
    return ['https:', 'http:', 'mailto:', 'file:'].includes(
      new URL(href).protocol
    )
  } catch {
    return true
  }
}

function isSafeMarkdownImageSource(src: string): boolean {
  try {
    return ['https:', 'http:'].includes(new URL(src).protocol)
  } catch {
    return false
  }
}
