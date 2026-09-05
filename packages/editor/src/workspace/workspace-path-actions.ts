import type {
  WorkspacePathActionRequest,
  WorkspacePersistenceApi
} from '@tylina/editor-host/workspace-persistence'

export interface WorkspacePathActions {
  reveal(request: WorkspacePathActionRequest): void
  showInfo(request: WorkspacePathActionRequest): void
  open(request: WorkspacePathActionRequest): void
  copy(request: WorkspacePathActionRequest): void
}

export function createWorkspacePathActions(
  api: WorkspacePersistenceApi | undefined
): WorkspacePathActions {
  return {
    reveal: (request) => runPathAction(
      api?.revealWorkspacePath?.(request),
      'Reveal workspace path failed'
    ),
    showInfo: (request) => runPathAction(
      api?.showWorkspacePathInfo(request),
      'Show workspace path info failed'
    ),
    open: (request) => runPathAction(
      api?.openWorkspacePath(request),
      'Open workspace path failed'
    ),
    copy: (request) => runPathAction(
      api?.copyWorkspacePath(request),
      'Copy workspace path failed'
    )
  }
}

function runPathAction(
  action: Promise<unknown> | undefined,
  message: string
): void {
  if (!action) return
  void action.catch((error) => console.error(message, error))
}
