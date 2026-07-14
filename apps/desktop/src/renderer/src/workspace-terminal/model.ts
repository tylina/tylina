import type { WorkspaceTerminalSessionDescriptor } from '../../../shared/workspace-terminal'

export interface WorkspaceTerminalSessionView extends WorkspaceTerminalSessionDescriptor {
  status: 'running' | 'exited'
  exitCode: number | null
}

export function createTerminalSessionView(
  descriptor: WorkspaceTerminalSessionDescriptor
): WorkspaceTerminalSessionView {
  return { ...descriptor, status: 'running', exitCode: null }
}

export function selectAdjacentTerminalId(
  sessions: readonly WorkspaceTerminalSessionView[],
  activeId: string | null,
  direction: -1 | 1
): string | null {
  if (sessions.length === 0) return null
  const activeIndex = sessions.findIndex((session) => session.id === activeId)
  const startIndex = activeIndex < 0 ? 0 : activeIndex
  return sessions[(startIndex + direction + sessions.length) % sessions.length]?.id ?? null
}

export function selectTerminalAfterClose(
  sessions: readonly WorkspaceTerminalSessionView[],
  closedId: string,
  activeId: string | null
): string | null {
  const closedIndex = sessions.findIndex((session) => session.id === closedId)
  const remaining = sessions.filter((session) => session.id !== closedId)
  if (remaining.length === 0) return null
  if (activeId !== closedId && remaining.some((session) => session.id === activeId)) {
    return activeId
  }
  return remaining[Math.min(Math.max(closedIndex, 0), remaining.length - 1)]?.id ?? null
}

export function clampTerminalPanelHeight(
  desiredHeight: number,
  layoutHeight: number
): number {
  const minimum = Math.min(160, Math.max(80, layoutHeight - 80))
  const maximum = Math.max(minimum, layoutHeight - 96)
  return Math.round(Math.min(maximum, Math.max(minimum, desiredHeight)))
}
