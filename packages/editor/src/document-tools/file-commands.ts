import { createCanonicalWorkspaceFileTools, type CanonicalFileOwner } from '@tylina/agent-tools/canonical-files'
import { createWorkspaceFileCommandHandler } from '@tylina/agent-tools/files'
import type { WorkspaceFileCommandHandler } from '@tylina/editor-host/workspace-file-commands'

export function createEditorFileCommandHandler(owner: CanonicalFileOwner | undefined,
  hasTransientEditor: () => boolean): WorkspaceFileCommandHandler | undefined {
  if (!owner) return undefined
  return async (request, signal) => {
    // Capture the workspace lifetime per call; every yielding operation rechecks it before mutation.
    const tools = createCanonicalWorkspaceFileTools({ ...owner, canEdit: () => owner.canEdit() && !hasTransientEditor() })
    return createWorkspaceFileCommandHandler(tools, {
      includeResourceWrite: true,
      includeDocumentImport: true
    })(request, signal)
  }
}
