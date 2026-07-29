import {
  IconCode,
  IconExternalLink,
  IconFolderSearch,
  IconLink
} from '@tabler/icons-react'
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

import { isAbsoluteWorkspacePath } from '../../../shared/workspace-path'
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

export const WorkspaceAgentMarkdown = memo(function WorkspaceAgentMarkdown({
  text,
  streaming = false,
  linkNavigation
}: {
  text: string
  streaming?: boolean
  linkNavigation?: WorkspaceAgentLinkNavigation
}): JSX.Element {
  const { t } = useI18n()
  const html = useMemo(
    () => streaming ? null : renderWorkspaceAgentMarkdown(text),
    [streaming, text]
  )
  const [linkPopover, setLinkPopover] =
    useState<WorkspaceAgentLinkPopoverState | null>(null)
  const popoverRef = useRef<HTMLDivElement | null>(null)
  const markdownRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => setLinkPopover(null), [text])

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

  if (html === null) {
    return (
      <div className="workspaceAgentMarkdown" data-streaming="true">
        <p>{text}</p>
      </div>
    )
  }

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
        dangerouslySetInnerHTML={{ __html: html }}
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
