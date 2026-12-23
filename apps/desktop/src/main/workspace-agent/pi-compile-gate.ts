import { randomUUID } from 'node:crypto'
import { createWorkspacePathChild } from '@tylina/editor-host/workspace-path'
import { isCanonicalVirtualWorkspaceRelativePath } from '@tylina/editor-host/virtual-workspace-path'
import type { FileMutationValidation } from '@tylina/agent-harness/file-tools'
import type { DocumentIntelligenceService } from '../document-intelligence/service'
import type { TylinaMcpRendererControl } from './tylina-mcp-renderer-control'
import { loadCanonicalTylinaMcpSnapshot } from './tylina-mcp-canonical-snapshot'

/** Preflight the actual native compiler against a live canonical overlay, then bind the write to that revision. */
export function createDesktopPiCompileGate({
  cwd, workspaceIdentityPath, renderer, intelligence
}: {
  cwd: string
  workspaceIdentityPath: string
  renderer: TylinaMcpRendererControl
  intelligence: Pick<DocumentIntelligenceService, 'validateWorkspace'>
}): NonNullable<FileMutationValidation['validateMutation']> {
  return async ({ filePath, content }, signal) => {
    if (!isCanonicalVirtualWorkspaceRelativePath(filePath)) throw new Error('Use a workspace-relative file path')
    const base = () => ({ requestId: randomUUID(), workspaceIdentityPath })
    const current = await renderer.request({ ...base(), kind: 'get-current-main-file' }, signal)
    if (current.kind !== 'get-current-main-file') throw new Error('The current main document is unavailable')
    const context = await renderer.request({ ...base(), kind: 'get-editor-context' }, signal)
    if (context.kind !== 'get-editor-context') throw new Error('The current source revision is unavailable')
    if (!current.mainFile) return { compileCheck: 'unavailable-no-main', expectedSourceRevision: context.context.revision }
    const mainFilePath = createWorkspacePathChild({ rootPath: cwd, relativePath: current.mainFile })
    const snapshot = await loadCanonicalTylinaMcpSnapshot({ rootPath: cwd, mainFilePath, signal },
      async (request, signal) => {
        const result = await renderer.request({ ...base(), ...request }, signal)
        if (result.kind !== 'get-workspace-snapshot') throw new Error('The current workspace snapshot is unavailable')
        return result.snapshot
      })
    if (snapshot.sourceRevision !== context.context.revision || !snapshot.workspace)
      throw new Error('The workspace changed while preparing the candidate. Read it again before editing.')
    // Native snapshots can resolve unchanged files from disk. A deletion cannot be
    // represented by merely omitting an overlay, since the old disk file may still exist.
    if (content === null) throw new Error('Native deletion preflight cannot reliably exclude the saved disk file. Use the editor for this deletion, or explicitly mark an intentional intermediate change.')
    const path = createWorkspacePathChild({ rootPath: cwd, relativePath: filePath })
    const candidate = { ...snapshot.workspace, diskRevision: randomUUID(),
      files: { ...snapshot.workspace.files, [path]: { path, contents: content } },
      resources: { ...snapshot.workspace.resources } }
    delete candidate.resources[path]
    const result = await intelligence.validateWorkspace({ workspace: candidate }, signal)
    const after = await renderer.request({ ...base(), kind: 'get-editor-context' }, signal)
    if (after.kind !== 'get-editor-context' || after.context.revision !== snapshot.sourceRevision)
      throw new Error('The workspace changed while compiling the candidate. Read it again before editing.')
    if (!result.valid) {
      const detail = result.diagnostics?.slice(0, 8).map(diagnostic => diagnostic.message).join('; ') || result.error || 'Compilation failed'
      throw new Error('The candidate was not applied because the main document would fail to compile: ' + detail.slice(0, 2000))
    }
    return { compileCheck: 'passed', expectedSourceRevision: snapshot.sourceRevision }
  }
}
