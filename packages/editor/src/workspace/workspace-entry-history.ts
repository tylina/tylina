import type { CanonicalFileOwner } from '@tylina/agent-tools/canonical-files'
import type { PersistedWorkspaceRecord, WorkspacePathMove } from '@tylina/editor-host/workspace-persistence'
import { remapPersistedWorkspaceRecordPaths } from './path-move'

/** Enroll only the affected file before its disk identity disappears. Never recurse into directories. */
export async function prepareWorkspaceEntryHistory(owner: CanonicalFileOwner, request: { rootPath: string; path: string }): Promise<void> {
  const before = owner.snapshot(), identity = owner.identity()
  if (before.rootPath !== request.rootPath) throw new Error('The workspace is no longer open')
  if (before.folders?.includes(request.path)) return
  if (!before.files[request.path] && before.resources[request.path]?.contentsBase64 === undefined) {
    await owner.materialize(request.path)
  }
  const current = owner.snapshot()
  if (owner.identity() !== identity || current.rootPath !== request.rootPath) throw new Error('The workspace is no longer open')
  if (!current.files[request.path] && current.resources[request.path]?.contentsBase64 === undefined) {
    throw new Error('The file could not be read before changing its path')
  }
}

/** A metadata-only rename receipt must not forget bytes already checked before the move. */
export function mergeMovedWorkspaceBaseline(previous: PersistedWorkspaceRecord, next: PersistedWorkspaceRecord,
  move: WorkspacePathMove): PersistedWorkspaceRecord {
  const moved = remapPersistedWorkspaceRecordPaths(previous, move)
  const files = { ...moved.files, ...next.files }, resources = { ...moved.resources }
  for (const [path, resource] of Object.entries(next.resources)) resources[path] = {
    ...resource, ...(resource.contentsBase64 === undefined && moved.resources[path]?.contentsBase64 !== undefined
      ? { contentsBase64: moved.resources[path].contentsBase64 } : {})
  }
  for (const path of Object.keys(next.files)) delete resources[path]
  for (const path of Object.keys(next.resources)) delete files[path]
  return { ...next, files, resources,
    filePaths: [...new Set([...(next.filePaths ?? []), ...(moved.filePaths ?? []), ...Object.keys(files), ...Object.keys(resources)])] }
}

export function isLoadedWorkspaceFile(workspace: Pick<PersistedWorkspaceRecord, 'files' | 'resources'>, path: string): boolean {
  return Boolean(workspace.files[path]) || workspace.resources[path]?.contentsBase64 !== undefined
}
