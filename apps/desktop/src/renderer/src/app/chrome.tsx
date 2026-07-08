import type { JSX } from 'react'
import {
  IconColumns2,
  IconLayoutSidebarLeftCollapse,
  IconLayoutSidebarLeftExpand
} from '@tabler/icons-react'

import type { Mode } from '../editor/state'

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

export interface AppTitlebarProps {
  editorMode: Mode
  isWorkspaceSidebarCollapsed: boolean
  onToggleWorkspaceSidebar: () => void
  onSwitchMode: (mode: Mode) => void
}

export function AppTitlebar({
  editorMode,
  isWorkspaceSidebarCollapsed,
  onToggleWorkspaceSidebar,
  onSwitchMode
}: AppTitlebarProps): JSX.Element {
  return (
    <div className="appTitlebar" aria-label="Window controls">
      <div className="appTitlebarControls">
        <button
          className="workspaceSidebarTopToggle"
          type="button"
          title={isWorkspaceSidebarCollapsed ? 'Open workspaces' : 'Close workspaces'}
          aria-label={isWorkspaceSidebarCollapsed ? 'Open workspaces' : 'Close workspaces'}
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
          title={`Current mode: ${editorMode}. Click to switch.`}
          aria-label={`Switch editor mode. Current mode: ${editorMode}.`}
          onClick={() => onSwitchMode(nextProductMode[editorMode])}
        >
          <IconColumns2 size={17} stroke={1.8} aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}
