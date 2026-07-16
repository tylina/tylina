export const WORKSPACE_SIDEBAR_WIDTH_STORAGE_KEY = 'tylina.workspaceSidebar.width'
export const DEFAULT_WORKSPACE_SIDEBAR_WIDTH_PX = 280
export const MIN_WORKSPACE_SIDEBAR_WIDTH_PX = 220
export const MAX_WORKSPACE_SIDEBAR_WIDTH_PX = 480

const MIN_WORKSPACE_EDITOR_WIDTH_PX = 360

export function createWorkspaceSidebarWidthFromPointer({
  clientX,
  containerLeft,
  containerWidth
}: {
  clientX: number
  containerLeft: number
  containerWidth: number
}): number {
  return clampWorkspaceSidebarWidth(clientX - containerLeft, containerWidth)
}

export function clampWorkspaceSidebarWidth(
  width: number,
  containerWidth: number
): number {
  if (!Number.isFinite(width) || !Number.isFinite(containerWidth) || containerWidth <= 0) {
    return DEFAULT_WORKSPACE_SIDEBAR_WIDTH_PX
  }

  return Math.min(
    createWorkspaceSidebarMaximumWidth(containerWidth),
    Math.max(MIN_WORKSPACE_SIDEBAR_WIDTH_PX, Math.round(width))
  )
}

export function createWorkspaceSidebarMaximumWidth(containerWidth: number): number {
  if (!Number.isFinite(containerWidth) || containerWidth <= 0) {
    return MAX_WORKSPACE_SIDEBAR_WIDTH_PX
  }

  return Math.max(
    MIN_WORKSPACE_SIDEBAR_WIDTH_PX,
    Math.min(MAX_WORKSPACE_SIDEBAR_WIDTH_PX, containerWidth - MIN_WORKSPACE_EDITOR_WIDTH_PX)
  )
}

export function parseStoredWorkspaceSidebarWidth(
  storedWidth: string | null,
  containerWidth: number
): number {
  if (!storedWidth) {
    return clampWorkspaceSidebarWidth(DEFAULT_WORKSPACE_SIDEBAR_WIDTH_PX, containerWidth)
  }

  const width = Number.parseFloat(storedWidth)
  if (!Number.isFinite(width)) {
    return clampWorkspaceSidebarWidth(DEFAULT_WORKSPACE_SIDEBAR_WIDTH_PX, containerWidth)
  }

  return clampWorkspaceSidebarWidth(width, containerWidth)
}

export function serializeWorkspaceSidebarWidth(width: number): string {
  if (!Number.isFinite(width)) {
    return String(DEFAULT_WORKSPACE_SIDEBAR_WIDTH_PX)
  }

  return String(Math.round(
    Math.min(MAX_WORKSPACE_SIDEBAR_WIDTH_PX, Math.max(MIN_WORKSPACE_SIDEBAR_WIDTH_PX, width))
  ))
}
