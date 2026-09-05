import type { JSX } from 'react'
import { useI18n } from '../app/locale'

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
  const { t } = useI18n()
  return (
    <section
      className="documentSurface workspaceSessionRestoringDocument"
      aria-busy="true"
      aria-label={t('workspace.restoring')}
      data-testid="workspace-session-restoring"
      data-preview-kind="workspace-restoring"
    />
  )
}
