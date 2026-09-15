import { createCanonicalWorkspaceFileTools, type CanonicalFileOwner } from '@tylina/agent-tools/canonical-files'
import { createWorkspaceFileToolRegistry } from '@tylina/agent-tools/files'
import type { WorkspaceFileCommandHandler } from '@tylina/editor-host/workspace-file-commands'

export function createEditorFileCommandHandler(owner: CanonicalFileOwner | undefined,
  hasTransientEditor: () => boolean): WorkspaceFileCommandHandler | undefined {
  if (!owner) return undefined
  return async (request, signal) => {
    // Capture the workspace lifetime per call; every yielding operation rechecks it before mutation.
    const tools = createCanonicalWorkspaceFileTools({ ...owner, canEdit: () => owner.canEdit() && !hasTransientEditor() })
    const result = await createWorkspaceFileToolRegistry(tools, {
      includeResourceWrite: true,
      includeDocumentImport: true
    }).call(request.tool, request.args, { signal })
    if (result.isError || !result.structuredContent) throw new Error('The file command did not return a receipt')
    return result.structuredContent as Record<string, unknown>
  }
}
