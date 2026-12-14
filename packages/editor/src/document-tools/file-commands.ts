import { createCanonicalWorkspaceFileTools, type CanonicalFileOwner } from '@tylina/agent-tools/canonical-files'
import { createWorkspaceFileCommandHandler, MAX_WORKSPACE_TEXT_CODE_UNITS } from '@tylina/agent-tools/files'
import { detectSourceLineEnding, normalizeSourceLineEndings } from '@tylina/editor-host/source-line-endings'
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

/** Prepare one existing Typst file's exact before/after text for a trusted host review.
 * Keep the returned apply closure inside the editor owner; never expose it as an Agent tool.
 * Host code must call apply only after an explicit user confirmation of this preview.
 */
export async function prepareReviewedTypstReplacement(
  owner: CanonicalFileOwner,
  hasTransientEditor: () => boolean,
  options: { file: string; source: string; expectedVersion: string; expectedSourceRevision: number },
  signal: AbortSignal
) {
  const { file, source, expectedVersion, expectedSourceRevision } = options
  if (!file.toLowerCase().endsWith('.typ') || source.length > MAX_WORKSPACE_TEXT_CODE_UNITS) {
    throw new Error('Review requires one existing Typst source file within the text budget')
  }
  if (!Number.isSafeInteger(expectedSourceRevision) || expectedSourceRevision < 0 ||
    owner.sourceRevision?.() !== expectedSourceRevision) {
    throw new Error('The live source revision changed or is unavailable')
  }
  const { rootPath, mainFilePath } = owner.snapshot()
  if (mainFilePath === null) throw new Error('There is no live main document to review')
  const initialIdentity = owner.identity(), stale = Symbol('review invalidated')
  const scoped = {
    ...owner,
    identity: () => {
      const current = owner.snapshot()
      return owner.identity() === initialIdentity && current.rootPath === rootPath && current.mainFilePath === mainFilePath
        ? initialIdentity : stale
    },
    canEdit: () => owner.canEdit() && !hasTransientEditor()
  }
  const tools = createCanonicalWorkspaceFileTools(scoped)
  const current = await tools.read(file, signal)
  if (current.text === null || current.text.length > MAX_WORKSPACE_TEXT_CODE_UNITS ||
    current.version !== expectedVersion || owner.sourceRevision?.() !== expectedSourceRevision) {
    throw new Error('The requested Typst source changed or is unavailable for review')
  }
  const after = normalizeSourceLineEndings(source, detectSourceLineEnding(current.text))
  if (current.text === after) throw new Error('The proposal does not change the document')
  let attempted = false
  return {
    before: current.text, after,
    async apply(applySignal: AbortSignal) {
      if (attempted) throw new Error('This reviewed proposal was already attempted')
      attempted = true
      if (scoped.identity() === stale) throw new Error('The reviewed workspace is no longer open')
      return tools.writeText(file, after, current.version, applySignal, expectedSourceRevision)
    }
  }
}
