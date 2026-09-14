import { randomUUID } from 'node:crypto'
import { createWorkspaceState } from '@tylina/document-intelligence'
import type { TylinaMcpSnapshotRequest, TylinaMcpWorkspaceSnapshot } from '@tylina/agent-tools/ports'
import { decodeBase64 } from '@tylina/editor-host/base64'
import { createWorkspacePathChild, createWorkspacePathExtension, createWorkspacePathRelative } from '@tylina/editor-host/workspace-path'
import { normalizeWorkspaceInspectionSnapshot, type WorkspaceInspectionHandler } from '@tylina/editor-host/workspace-inspection'

/** Map the session's canonical overlays into its native storage root, including virtual Drafts. */
export async function loadCanonicalTylinaMcpSnapshot(request: TylinaMcpSnapshotRequest,
  read: WorkspaceInspectionHandler, sha256: (value: string) => string): Promise<TylinaMcpWorkspaceSnapshot> {
  const { rootPath, mainFilePath, materializedSourceFilePath = mainFilePath,
    materializedResourceFilePath } = request
  const relative = (path: string | null) => {
    if (path === null) return null
    const file = createWorkspacePathRelative({ rootPath, path })
    if (!file || createWorkspacePathExtension(path).toLowerCase() !== '.typ') throw new Error('The requested Typst source is not a workspace file')
    return file
  }
  const resourceFile = materializedResourceFilePath === undefined || materializedResourceFilePath === null
    ? null
    : createWorkspacePathRelative({ rootPath, path: materializedResourceFilePath })
  if (materializedResourceFilePath && !resourceFile) {
    throw new Error('The requested source document is not a workspace file')
  }
  const mainFile = relative(mainFilePath), sourceFile = relative(materializedSourceFilePath)
  const snapshot = normalizeWorkspaceInspectionSnapshot(await read({
    kind: 'get-workspace-snapshot',
    mainFile,
    sourceFile,
    resourceFile
  }, request.signal))
  if (!snapshot || snapshot.mainFile !== mainFile) throw new Error('Tylina returned an invalid canonical workspace snapshot')
  const result = { mainFileRelativePath: mainFile, sourceFileCount: snapshot.sourceFileCount, resourceFileCount: snapshot.resourceFileCount }
  const resource = resourceFile ? snapshot.resources[resourceFile] : undefined
  if (resourceFile && !resource) {
    throw new Error('The requested source document was not materialized')
  }
  const materializedResource = resourceFile && resource
    ? {
        path: materializedResourceFilePath!,
        bytes: decodeBase64(resource.contentsBase64, 32 * 1024 * 1024)
      }
    : undefined
  if (!mainFile || !Object.hasOwn(snapshot.files, mainFile)) {
    return {
      ...result,
      workspace: null,
      mainFileSha256: null,
      ...(materializedResource ? { materializedResource } : {})
    }
  }
  if (sourceFile && !Object.hasOwn(snapshot.files, sourceFile)) throw new Error('The requested Typst source was not materialized')
  const absolute = (file: string) => createWorkspacePathChild({ rootPath, relativePath: file })
  return { ...result, mainFileSha256: sha256(snapshot.files[mainFile]), workspace: createWorkspaceState({
    rootPath, mainFilePath: absolute(mainFile), rootAccess: 'filesystem', diskRevision: randomUUID(),
    files: Object.fromEntries(Object.entries(snapshot.files).map(([file, contents]) => [absolute(file), contents])),
    resources: Object.fromEntries(Object.entries(snapshot.resources).map(([file, resource]) => {
      const path = absolute(file)
      return [path, { ...resource, path }]
    }))
  }), ...(materializedResource ? { materializedResource } : {}) }
}
