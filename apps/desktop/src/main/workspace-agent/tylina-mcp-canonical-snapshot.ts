import { randomUUID } from 'node:crypto'
import { createWorkspaceState } from '@tylina/document-intelligence'
import type { TylinaMcpSnapshotRequest, TylinaMcpWorkspaceSnapshot } from '@tylina/agent-tools/ports'
import { createWorkspacePathChild, createWorkspacePathExtension, createWorkspacePathRelative } from '@tylina/editor-host/workspace-path'
import { normalizeWorkspaceInspectionSnapshot, type WorkspaceInspectionHandler } from '@tylina/editor-host/workspace-inspection'

/** Map the session's canonical overlays into its native storage root, including virtual Drafts. */
export async function loadCanonicalTylinaMcpSnapshot(request: TylinaMcpSnapshotRequest,
  read: WorkspaceInspectionHandler, sha256: (value: string) => string): Promise<TylinaMcpWorkspaceSnapshot> {
  const { rootPath, mainFilePath, materializedSourceFilePath = mainFilePath } = request
  const relative = (path: string | null) => {
    if (path === null) return null
    const file = createWorkspacePathRelative({ rootPath, path })
    if (!file || createWorkspacePathExtension(path).toLowerCase() !== '.typ') throw new Error('The requested Typst source is not a workspace file')
    return file
  }
  const mainFile = relative(mainFilePath), sourceFile = relative(materializedSourceFilePath)
  const snapshot = normalizeWorkspaceInspectionSnapshot(await read({ kind: 'get-workspace-snapshot', mainFile, sourceFile }, request.signal))
  if (!snapshot || snapshot.mainFile !== mainFile) throw new Error('Tylina returned an invalid canonical workspace snapshot')
  const result = { mainFileRelativePath: mainFile, sourceFileCount: snapshot.sourceFileCount, resourceFileCount: snapshot.resourceFileCount }
  if (!mainFile || !Object.hasOwn(snapshot.files, mainFile)) return { ...result, workspace: null, mainFileSha256: null }
  if (sourceFile && !Object.hasOwn(snapshot.files, sourceFile)) throw new Error('The requested Typst source was not materialized')
  const absolute = (file: string) => createWorkspacePathChild({ rootPath, relativePath: file })
  return { ...result, mainFileSha256: sha256(snapshot.files[mainFile]), workspace: createWorkspaceState({
    rootPath, mainFilePath: absolute(mainFile), rootAccess: 'filesystem', diskRevision: randomUUID(),
    files: Object.fromEntries(Object.entries(snapshot.files).map(([file, contents]) => [absolute(file), contents])),
    resources: Object.fromEntries(Object.entries(snapshot.resources).map(([file, resource]) => {
      const path = absolute(file)
      return [path, { ...resource, path }]
    }))
  }) }
}
