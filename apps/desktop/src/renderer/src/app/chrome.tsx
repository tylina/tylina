import { useEffect, useRef, useState } from 'react'
import type { JSX, PointerEvent as ReactPointerEvent } from 'react'
import {
  IconColumns2,
  IconHistory,
  IconLayoutSidebarLeftCollapse,
  IconLayoutSidebarLeftExpand,
  IconPresentation
} from '@tabler/icons-react'

import type { Mode } from '../editor/state'
import { useI18n } from './locale'

const nextProductMode: Record<Mode, Mode> = {
  document: 'split',
  source: 'split',
  split: 'document'
}

export function createWindowDocumentTitle(activeWorkspaceTitle: string): string {
  const title = activeWorkspaceTitle.trim()
  return title || 'Untitled'
}

export function isPointerNearAppTitlebar(
  clientX: number,
  clientY: number,
  viewportWidth: number
): boolean {
  if (clientY < 0) {
    return false
  }

  if (clientY <= 58) {
    return true
  }

  return clientY <= 82 && clientX >= Math.max(0, viewportWidth - 168)
}

export interface AppTitlebarChromeState {
  isTitlebarChromeRevealed: boolean
  handleAppPointerMove: (event: ReactPointerEvent<HTMLElement>) => void
  handleAppPointerLeave: () => void
}

export function useAppTitlebarChrome(): AppTitlebarChromeState {
  const [isTitlebarChromeRevealed, setIsTitlebarChromeRevealed] = useState(false)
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
    handleAppPointerMove(event) {
      if (isPointerNearAppTitlebar(event.clientX, event.clientY, window.innerWidth)) {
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
  editorMode: Mode
  isWorkspaceSidebarCollapsed: boolean
  isWorkspaceHistoryAvailable: boolean
  isSlidesModeEnabled: boolean
  onToggleSlidesMode: () => void
  onShowWorkspaceHistory: () => void
  onToggleWorkspaceSidebar: () => void
  onSwitchMode: (mode: Mode) => void
}

export function AppTitlebar({
  editorMode,
  isWorkspaceSidebarCollapsed,
  isWorkspaceHistoryAvailable,
  isSlidesModeEnabled,
  onToggleSlidesMode,
  onShowWorkspaceHistory,
  onToggleWorkspaceSidebar,
  onSwitchMode
}: AppTitlebarProps): JSX.Element {
  const { t } = useI18n()
  return (
    <div className="appTitlebar" aria-label={t('chrome.controls')}>
      <div className="appTitlebarControls">
        <button
          className="slidesModeButton"
          type="button"
          title={t(isSlidesModeEnabled ? 'slides.exit' : 'menu.slidesMode')}
          aria-label={t(isSlidesModeEnabled ? 'slides.exit' : 'menu.slidesMode')}
          aria-pressed={isSlidesModeEnabled}
          onClick={onToggleSlidesMode}
        >
          <IconPresentation size={17} stroke={1.8} aria-hidden="true" />
        </button>
        <button
          className="historyButton"
          type="button"
          title={t('history.title')}
          aria-label={t('history.title')}
          disabled={!isWorkspaceHistoryAvailable}
          onClick={onShowWorkspaceHistory}
        >
          <IconHistory size={17} stroke={1.8} aria-hidden="true" />
        </button>
        <button
          className="workspaceSidebarTopToggle"
          type="button"
          title={t(isWorkspaceSidebarCollapsed ? 'workspace.open' : 'workspace.close')}
          aria-label={t(isWorkspaceSidebarCollapsed ? 'workspace.open' : 'workspace.close')}
          onClick={onToggleWorkspaceSidebar}
        >
          {isWorkspaceSidebarCollapsed ? (
            <IconLayoutSidebarLeftExpand size={17} stroke={1.8} aria-hidden="true" />
          ) : (
            <IconLayoutSidebarLeftCollapse size={17} stroke={1.8} aria-hidden="true" />
          )}
        </button>
        <button
          className="modeButton"
          type="button"
          title={t('chrome.modeTitle', { mode: editorMode })}
          aria-label={t('chrome.modeLabel', { mode: editorMode })}
          onClick={() => onSwitchMode(nextProductMode[editorMode])}
        >
          <IconColumns2 size={17} stroke={1.8} aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}
