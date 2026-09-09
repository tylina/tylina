import type { CanonicalFileOwner } from '@tylina/agent-tools/canonical-files'
import type { PersistedWorkspaceRecord, WorkspacePathMove } from '@tylina/editor-host/workspace-persistence'
import { remapPersistedWorkspaceRecordPaths } from './path-move'
import { createWorkspacePathParent, isWorkspacePathAtOrInside } from '@tylina/editor-host/workspace-path'

/** Admit only the selected subtree before changing its identity; unrelated files stay lazy. */
export async function prepareWorkspaceEntryHistory(owner: CanonicalFileOwner, request: { rootPath: string; path: string }): Promise<void> {
  const before = owner.snapshot(), identity = owner.identity()
  if (before.rootPath !== request.rootPath) throw new Error('The workspace is no longer open')
  const current = () => {
    const value = owner.snapshot()
    if (owner.identity() !== identity || value.rootPath !== request.rootPath) throw new Error('The workspace is no longer open')
    return value
  }
  if (before.folders?.includes(request.path)) {
    if (!owner.discoverDirectory) throw new Error('This host cannot enumerate the selected folder for Undo')
    // The folder itself is an entry of its parent. Refresh that metadata before
    // capturing the subtree, without reading any sibling directory's contents.
    const parent = createWorkspacePathParent(request.path)
    if (parent && isWorkspacePathAtOrInside(parent, request.rootPath)) {
      await owner.discoverDirectory(parent)
      current()
    }
    const pending = [request.path], visited = new Set<string>()
    while (pending.length) {
      current()
      const path = pending.shift()!
      if (visited.has(path)) continue
      if (visited.size >= 512) throw new Error('This operation exceeds the directory limit; select a smaller folder')
      visited.add(path)
      await owner.discoverDirectory(path)
      const state = current()
      if ((state.filePaths?.filter(file => isWorkspacePathAtOrInside(file, request.path)).length ?? 0) > 4096) {
        throw new Error('This operation exceeds the file limit; select a smaller folder')
      }
      for (const folder of state.folders ?? []) {
        if (createWorkspacePathParent(folder) === path && !visited.has(folder)) pending.push(folder)
      }
    }
  }
  const state = current()
  const paths = before.folders?.includes(request.path)
    ? [...new Set([...(state.filePaths ?? []), ...Object.keys(state.files), ...Object.keys(state.resources)])]
      .filter(path => isWorkspacePathAtOrInside(path, request.path)) : [request.path]
  if (paths.length > 4096) throw new Error('This operation exceeds the file limit; select a smaller folder')
  let bytes = 0
  for (const path of paths) {
    if (!isLoadedWorkspaceFile(current(), path)) await owner.materialize(path)
    const state = current()
    if (!isLoadedWorkspaceFile(state, path)) throw new Error('The file could not be read before changing its path')
    const text = state.files[path], encoded = state.resources[path]?.contentsBase64
    const size = text ? new TextEncoder().encode(text.contents).byteLength
      : encoded ? encoded.length * 3 / 4 - (encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0) : 0
    if (size > 64 * 1024 * 1024 || (bytes += size) > 128 * 1024 * 1024) {
      throw new Error('This operation exceeds the byte limit; select a smaller folder')
    }
  }
}

/** Host mutations may return an index without rereading unchanged source/resource bytes. */
export function mergeWorkspaceMutationBaseline(previous: PersistedWorkspaceRecord, next: PersistedWorkspaceRecord): PersistedWorkspaceRecord {
  const paths = new Set(next.filePaths ?? Object.keys(next.files))
  const files = { ...next.files }, resources = { ...next.resources }
  for (const [path, file] of Object.entries(previous.files)) {
    if (paths.has(path) && !files[path] && !resources[path]) files[path] = file
  }
  for (const [path, resource] of Object.entries(resources)) {
    if (resource.contentsBase64 === undefined && previous.resources[path]?.contentsBase64 !== undefined) {
      resources[path] = { ...resource, contentsBase64: previous.resources[path].contentsBase64 }
    }
  }
  return { ...next, files, resources }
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
  return { ...next, files, resources, entryModes: { ...moved.entryModes, ...next.entryModes },
    filePaths: [...new Set([...(next.filePaths ?? []), ...(moved.filePaths ?? []), ...Object.keys(files), ...Object.keys(resources)])] }
}

export function isLoadedWorkspaceFile(workspace: Pick<PersistedWorkspaceRecord, 'files' | 'resources'>, path: string): boolean {
  return Boolean(workspace.files[path]) || workspace.resources[path]?.contentsBase64 !== undefined
}
