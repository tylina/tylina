import type { WorkspaceTerminalSessionDescriptor } from '@tylina/editor-host/workspace-terminal'

export interface WorkspaceTerminalSessionView extends WorkspaceTerminalSessionDescriptor {
  status: 'running' | 'exited'
  exitCode: number | null
}

export type WorkspaceTerminalPlacement = 'bottom' | 'right'

export function createDefaultTerminalPanelWidth(viewportWidth: number): number {
  return Math.min(420, Math.max(320, Math.round(viewportWidth * 0.3)))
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

export function clampTerminalPanelWidth(
  desiredWidth: number,
  layoutWidth: number
): number {
  const minimum = Math.min(320, Math.max(220, layoutWidth - 240))
  const maximum = Math.max(minimum, layoutWidth - 320)
  return Math.round(Math.min(maximum, Math.max(minimum, desiredWidth)))
}

export function revealTerminalTabScrollLeft({
  currentScrollLeft,
  viewportWidth,
  itemStart,
  itemWidth
}: {
  currentScrollLeft: number
  viewportWidth: number
  itemStart: number
  itemWidth: number
}): number {
  if (viewportWidth <= 0) return currentScrollLeft
  if (itemStart < currentScrollLeft) return Math.max(0, itemStart)
  const itemEnd = itemStart + itemWidth
  if (itemEnd > currentScrollLeft + viewportWidth) {
    return Math.max(0, itemEnd - viewportWidth)
  }
  return currentScrollLeft
}
