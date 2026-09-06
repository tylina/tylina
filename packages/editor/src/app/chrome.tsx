import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { JSX, PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import IconColumns2 from '@tabler/icons-react/dist/esm/icons/IconColumns2.mjs'
import IconHistory from '@tabler/icons-react/dist/esm/icons/IconHistory.mjs'
import IconLayoutSidebarLeftCollapse from '@tabler/icons-react/dist/esm/icons/IconLayoutSidebarLeftCollapse.mjs'
import IconLayoutSidebarLeftExpand from '@tabler/icons-react/dist/esm/icons/IconLayoutSidebarLeftExpand.mjs'
import IconPresentation from '@tabler/icons-react/dist/esm/icons/IconPresentation.mjs'
import IconRestore from '@tabler/icons-react/dist/esm/icons/IconRestore.mjs'
import IconSparkles from '@tabler/icons-react/dist/esm/icons/IconSparkles.mjs'

import {
  DocumentPreviewZoomChromeProvider,
  useDocumentPreviewZoomChrome
} from '../document/document-preview-zoom-chrome'
import type { Mode } from '../editor/state'
import { useI18n } from './locale'
import { useEditorHost } from './editor-host'

const nextProductMode: Record<Mode, Mode> = {
  document: 'split',
  source: 'split',
  split: 'document'
}

export type AppTitlebarDock = 'left' | 'right'

export function createWindowDocumentTitle(activeWorkspaceTitle: string): string {
  const title = activeWorkspaceTitle.trim()
  return title || 'Untitled'
}

export function resolveAppTitlebarDock(
  clientX: number,
  clientY: number,
  viewportWidth: number
): AppTitlebarDock | null {
  if (clientY < 0) return null
  if (clientY <= 58) {
    return clientX <= viewportWidth / 2 ? 'left' : 'right'
  }
  if (clientY > 82) return null
  if (clientX <= 168) return 'left'
  if (clientX >= Math.max(0, viewportWidth - 168)) return 'right'
  return null
}

export function isPointerNearAppTitlebar(
  clientX: number,
  clientY: number,
  viewportWidth: number
): boolean {
  return resolveAppTitlebarDock(clientX, clientY, viewportWidth) !== null
}

export interface AppTitlebarChromeState {
  isTitlebarChromeRevealed: boolean
  titlebarChromeDock: AppTitlebarDock
  handleAppPointerMove: (event: ReactPointerEvent<HTMLElement>) => void
  handleAppPointerLeave: () => void
}

export function useAppTitlebarChrome(): AppTitlebarChromeState {
  const [isTitlebarChromeRevealed, setIsTitlebarChromeRevealed] = useState(false)
  const [titlebarChromeDock, setTitlebarChromeDock] =
    useState<AppTitlebarDock>('right')
  const titlebarRevealTimeoutRef = useRef<number | null>(null)

  const scheduleTitlebarHide = (delayMs: number): void => {
    if (titlebarRevealTimeoutRef.current !== null) {
      window.clearTimeout(titlebarRevealTimeoutRef.current)
    }

    titlebarRevealTimeoutRef.current = window.setTimeout(() => {
      setIsTitlebarChromeRevealed(false)
      titlebarRevealTimeoutRef.current = null
    }, delayMs)
  }

  const revealTitlebarChrome = (delayMs = 1200): void => {
    setIsTitlebarChromeRevealed(true)
    scheduleTitlebarHide(delayMs)
  }

  useEffect(() => {
    return () => {
      if (titlebarRevealTimeoutRef.current !== null) {
        window.clearTimeout(titlebarRevealTimeoutRef.current)
      }
    }
  }, [])

  return {
    isTitlebarChromeRevealed,
    titlebarChromeDock,
    handleAppPointerMove(event) {
      const bounds = event.currentTarget.getBoundingClientRect()
      const dock = resolveAppTitlebarDock(
        event.clientX - bounds.left,
        event.clientY - bounds.top,
        bounds.width
      )
      if (dock) {
        setTitlebarChromeDock(dock)
        revealTitlebarChrome()
        return
      }

      if (isTitlebarChromeRevealed) {
        scheduleTitlebarHide(280)
      }
    },
    handleAppPointerLeave() {
      scheduleTitlebarHide(200)
    }
  }
}

export interface AppTitlebarProps {
  dock: AppTitlebarDock
  editorMode: Mode
  isWorkspaceSidebarCollapsed: boolean
  isWorkspaceHistoryAvailable: boolean
  isSlidesModeEnabled: boolean
  isAgentOpen?: boolean
  onToggleAgent?: () => void
  onToggleSlidesMode: () => void
  onShowWorkspaceHistory: () => void
  onToggleWorkspaceSidebar: () => void
  onSwitchMode: (mode: Mode) => void
}

export function DocumentChromeSurface({
  children,
  ...props
}: Omit<AppTitlebarProps, 'dock'> & {
  children: ReactNode
  chromeEnabled: boolean
}): JSX.Element {
  return (
    <DocumentPreviewZoomChromeProvider>
      <DocumentChromeSurfaceContent {...props}>
        {children}
      </DocumentChromeSurfaceContent>
    </DocumentPreviewZoomChromeProvider>
  )
}

function DocumentChromeSurfaceContent({
  children,
  chromeEnabled,
  ...titlebarProps
}: Omit<AppTitlebarProps, 'dock'> & {
  children: ReactNode
  chromeEnabled: boolean
}): JSX.Element {
  const chrome = useAppTitlebarChrome()
  const hosted = Boolean(useEditorHost()?.chrome)
  const { t } = useI18n()
  return (
    <div
      className="documentChromeSurface"
      data-titlebar-revealed={chrome.isTitlebarChromeRevealed ? 'true' : 'false'}
      data-sidebar-revealed={chrome.isTitlebarChromeRevealed && chrome.titlebarChromeDock === 'left' ? 'true' : 'false'}
      onPointerMove={chrome.handleAppPointerMove}
      onPointerLeave={chrome.handleAppPointerLeave}
    >
      {chromeEnabled ? (
        <AppTitlebar dock={hosted ? 'right' : chrome.titlebarChromeDock} {...titlebarProps} />
      ) : null}
      {chromeEnabled && hosted ? <button type="button" className="workspaceSidebarCornerToggle"
        aria-label={t(titlebarProps.isWorkspaceSidebarCollapsed ? 'workspace.open' : 'workspace.close')}
        title={t(titlebarProps.isWorkspaceSidebarCollapsed ? 'workspace.open' : 'workspace.close')}
        aria-pressed={!titlebarProps.isWorkspaceSidebarCollapsed}
        onPointerDown={(event) => { if (event.button === 0) event.preventDefault() }}
        onClick={titlebarProps.onToggleWorkspaceSidebar}>
        {titlebarProps.isWorkspaceSidebarCollapsed
          ? <IconLayoutSidebarLeftExpand size={17} stroke={1.8} aria-hidden="true" />
          : <IconLayoutSidebarLeftCollapse size={17} stroke={1.8} aria-hidden="true" />}
      </button> : null}
      {children}
    </div>
  )
}

export function AppTitlebar({
  dock,
  editorMode,
  isWorkspaceSidebarCollapsed,
  isWorkspaceHistoryAvailable,
  isSlidesModeEnabled,
  isAgentOpen,
  onToggleAgent,
  onToggleSlidesMode,
  onShowWorkspaceHistory,
  onToggleWorkspaceSidebar,
  onSwitchMode
}: AppTitlebarProps): JSX.Element {
  const { t } = useI18n()
  const previewZoom = useDocumentPreviewZoomChrome()
  const host = useEditorHost()
  const toolbar = host?.chrome?.documentControls
  const openAgent = host?.agentNavigation?.open ?? onToggleAgent
  const controls = [
    ...(previewZoom.isZoomed ? [
      <button
        aria-label={t('slides.zoom.reset')}
        className="previewZoomResetButton"
        data-action="reset-preview-zoom"
        key="preview-zoom-reset"
        onPointerDown={(event) => { if (event.button === 0) event.preventDefault() }}
        onClick={(event) => {
          if (document.activeElement === event.currentTarget) {
            const next = Array.from(event.currentTarget.parentElement!.querySelectorAll('button'))
              .find((button) => button !== event.currentTarget && !button.disabled && button.getClientRects().length > 0)
            next?.focus({ preventScroll: true })
          }
          previewZoom.reset()
        }}
        title={`${t('slides.zoom.reset')} (${previewZoom.percentage}%)`}
        type="button"
      >
        <IconRestore aria-hidden="true" size={17} stroke={1.8} />
      </button>
    ] : []),
    ...(openAgent ? [
      <button
        className="agentButton"
        type="button"
        title={t('menu.agent')}
        aria-label={t('menu.agent')}
        aria-pressed={host?.agentNavigation ? undefined : Boolean(isAgentOpen)}
        onClick={openAgent}
        key="agent"
      >
        <IconSparkles size={16} stroke={1.8} aria-hidden="true" />
      </button>
    ] : []),
    <button
      className="slidesModeButton"
      type="button"
      title={t(isSlidesModeEnabled ? 'slides.exit' : 'menu.slidesMode')}
      aria-label={toolbar ? t('chrome.slides') : t(isSlidesModeEnabled ? 'slides.exit' : 'menu.slidesMode')}
      aria-pressed={isSlidesModeEnabled}
      onClick={onToggleSlidesMode}
      key="slides"
    >
      <IconPresentation size={17} stroke={1.8} aria-hidden="true" />
    </button>,
    <button
      className="historyButton"
      type="button"
      title={t('history.title')}
      aria-label={t('history.title')}
      disabled={!isWorkspaceHistoryAvailable}
      onClick={() => onShowWorkspaceHistory()}
      key="history"
    >
      <IconHistory size={17} stroke={1.8} aria-hidden="true" />
    </button>,
    <button
      className="modeButton"
      type="button"
      title={t('chrome.modeTitle', { mode: editorMode })}
      aria-label={toolbar ? t('chrome.split') : t('chrome.modeLabel', { mode: editorMode })}
      aria-pressed={editorMode === 'split'}
      onClick={() => onSwitchMode(nextProductMode[editorMode])}
      key="mode"
    >
      <IconColumns2 size={17} stroke={1.8} aria-hidden="true" />
    </button>,
    <button
      className="workspaceSidebarTopToggle"
      type="button"
      title={t(isWorkspaceSidebarCollapsed ? 'workspace.open' : 'workspace.close')}
      aria-label={toolbar ? t('chrome.sidebar') : t(isWorkspaceSidebarCollapsed ? 'workspace.open' : 'workspace.close')}
      aria-pressed={!isWorkspaceSidebarCollapsed}
      onClick={onToggleWorkspaceSidebar}
      key="sidebar"
    >
      {isWorkspaceSidebarCollapsed ? (
        <IconLayoutSidebarLeftExpand size={17} stroke={1.8} aria-hidden="true" />
      ) : (
        <IconLayoutSidebarLeftCollapse size={17} stroke={1.8} aria-hidden="true" />
      )}
    </button>
  ]
  const surface = (
    <div className="appTitlebar" data-dock={dock} data-presentation={toolbar ? 'toolbar' : 'floating'} aria-label={t('chrome.controls')}>
      <div className="appTitlebarControls">
        {dock === 'left' ? [...controls].reverse() : controls}
      </div>
    </div>
  )
  return toolbar ? createPortal(surface, toolbar) : surface
}
