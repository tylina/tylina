import type { JSX } from 'react'

export type WorkspaceSessionSurfaceKind = 'restoring' | 'workspace-empty' | 'editor'

export function resolveWorkspaceSessionSurfaceKind({
  hasLoadedWorkspaceSession,
  isBrowsingWorkspaceWithoutMain
}: {
  hasLoadedWorkspaceSession: boolean
  isBrowsingWorkspaceWithoutMain: boolean
}): WorkspaceSessionSurfaceKind {
  if (!hasLoadedWorkspaceSession) {
    return 'restoring'
  }

  return isBrowsingWorkspaceWithoutMain ? 'workspace-empty' : 'editor'
}

export function WorkspaceSessionRestoringSurface(): JSX.Element {
  return (
    <section
      className="documentSurface workspaceSessionRestoringDocument"
      aria-busy="true"
      aria-label="Restoring workspace"
      data-testid="workspace-session-restoring"
      data-preview-kind="workspace-restoring"
    />
  )
}
