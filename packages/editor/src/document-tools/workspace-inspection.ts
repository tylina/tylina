import type { CanonicalFileOwner } from '@tylina/agent-tools/canonical-files'
import type { WorkspaceInspectionHandler, WorkspaceInspectionSnapshot } from '@tylina/editor-host/workspace-inspection'
import { createWorkspacePathChild, createWorkspacePathExtension, createWorkspacePathRelative } from '@tylina/editor-host/workspace-path'

export function createEditorWorkspaceInspection(owner: CanonicalFileOwner | undefined): WorkspaceInspectionHandler | undefined {
  if (!owner) return undefined
  return async (request, signal) => {
    const identity = owner.identity(), rootPath = owner.snapshot().rootPath
    const current = () => {
      signal?.throwIfAborted()
      const snapshot = owner.snapshot()
      if (owner.identity() !== identity || snapshot.rootPath !== rootPath) throw new Error('The Agent workspace is no longer open')
      return snapshot
    }
    for (const file of new Set([
      request.mainFile,
      request.sourceFile,
      request.resourceFile
    ])) {
      if (!file) continue
      const path = createWorkspacePathChild({ rootPath, relativePath: file })
      const loaded = current()
      if (!loaded.files[path] && loaded.resources[path]?.contentsBase64 === undefined) {
        await owner.materialize(path, signal)
      }
      current()
    }
    // Capture one synchronous canonical revision. Transient previews, anchors and composition are not source.
    const snapshot = current()
    const sourceRevision = owner.sourceRevision?.()
    const relative = (path: string) => {
      const file = createWorkspacePathRelative({ rootPath, path })
      if (!file) throw new Error('The requested source is outside the Agent workspace')
      return file
    }
    const files = Object.fromEntries(Object.entries(snapshot.files).map(([path, file]) => [relative(path), file.contents]))
    const resources: WorkspaceInspectionSnapshot['resources'] = Object.fromEntries(Object.entries(snapshot.resources)
      .flatMap(([path, resource]) => resource.contentsBase64 === undefined ? [] : [[relative(path),
        { kind: resource.kind, contentsBase64: resource.contentsBase64 }]]))
    const paths = new Set([...(snapshot.filePaths ?? []), ...Object.keys(snapshot.files), ...Object.keys(snapshot.resources)])
    const sourceFileCount = [...paths].filter((path) => createWorkspacePathExtension(path).toLowerCase() === '.typ').length
    return { mainFile: request.mainFile,
      ...(sourceRevision === undefined ? {} : { sourceRevision }),
      files, resources, sourceFileCount, resourceFileCount: paths.size - sourceFileCount }
  }
}
