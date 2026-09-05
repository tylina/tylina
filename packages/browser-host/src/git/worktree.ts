import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { createWorkspacePathRelative } from '@tylina/editor-host/workspace-path'
import { isCanonicalVirtualWorkspaceRelativePath } from '@tylina/editor-host/virtual-workspace-path'
import { gitIgnore, gitObject, type GitFile, type GitObject, type GitRepositoryState } from '@tylina/repository'
import { decodeBase64, FILE_SIZE_LIMIT, WORKSPACE_FILE_LIMIT, WORKSPACE_SIZE_LIMIT } from '../workspace/bytes'

export async function gitWorktree(workspace: PersistedWorkspaceRecord, state: GitRepositoryState, signal: AbortSignal) {
  const relative = (path: string) => {
    const value = createWorkspacePathRelative({ rootPath: workspace.rootPath, path })
    if (value === null || !isCanonicalVirtualWorkspaceRelativePath(value)) throw new Error('Invalid workspace Git path')
    return value
  }
  const ignored = gitIgnore(Object.values(workspace.files).map((file) => ({ path: relative(file.path), text: file.contents })))
  const tracked = new Map([...state.head.files, ...state.index].map((file) => [file.path, file]))
  const files: GitFile[] = [], objects = new Map<string, GitObject>()
  const paths = [...Object.keys(workspace.files), ...Object.keys(workspace.resources)]
  if (paths.length > WORKSPACE_FILE_LIMIT) throw new Error('The workspace exceeds the Git file limit')
  let total = 0
  for (const absolute of paths) {
    signal.throwIfAborted()
    const path = relative(absolute)
    if (path.split('/').includes('.git')) continue
    if (!tracked.has(path) && ignored(path)) continue
    const resource = workspace.resources[absolute]
    if (!workspace.files[absolute] && resource?.contentsBase64 === undefined) throw new Error('Materialize the resource before staging it')
    const bytes = workspace.files[absolute] ? new TextEncoder().encode(workspace.files[absolute].contents)
      : decodeBase64(resource.contentsBase64!)
    total += bytes.length
    if (bytes.length > FILE_SIZE_LIMIT || total > WORKSPACE_SIZE_LIMIT) throw new Error('The workspace exceeds the Git size limit')
    const object = await gitObject('blob', bytes)
    objects.set(object.oid, object)
    files.push({ path, sha: object.oid, mode: tracked.get(path)?.mode ?? '100644' })
  }
  signal.throwIfAborted()
  return { files, objects }
}
