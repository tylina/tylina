import { createWorkspaceState } from '@tylina/document-intelligence'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { createWorkspacePathExtension } from '@tylina/editor-host/workspace-path'
import type { TylinaMcpSnapshotRequest, TylinaMcpWorkspaceSnapshot } from './ports'
import { createTylinaMcpDisplayRelativePath } from './workspace-paths'
import { sha256 } from './crypto'

/** Capture canonical memory bytes before awaiting hashing or compiler work. */
export async function createMemoryMcpWorkspaceSnapshot(
  current: PersistedWorkspaceRecord | null,
  { rootPath, mainFilePath, materializedSourceFilePath = mainFilePath }: TylinaMcpSnapshotRequest
): Promise<TylinaMcpWorkspaceSnapshot> {
  if (!current || current.rootPath !== rootPath) throw new Error('The Agent workspace is no longer open')
  if (current.rootAccess === 'filesystem') throw new Error('The memory tool host cannot read filesystem workspaces')
  const snapshot = structuredClone(current)
  const filePaths = [...new Set([...Object.keys(snapshot.files), ...Object.keys(snapshot.resources), ...snapshot.filePaths ?? []])]
  const sourceFileCount = filePaths.filter((path) => createWorkspacePathExtension(path).toLowerCase() === '.typ').length
  const mainFileRelativePath = mainFilePath ? createTylinaMcpDisplayRelativePath(rootPath, mainFilePath) : null
  const result = { mainFileRelativePath, sourceFileCount, resourceFileCount: filePaths.length - sourceFileCount }
  if (!mainFilePath || !snapshot.files[mainFilePath]) return { ...result, workspace: null, mainFileSha256: null }
  if (materializedSourceFilePath && (createWorkspacePathExtension(materializedSourceFilePath).toLowerCase() !== '.typ' ||
    !snapshot.files[materializedSourceFilePath])) throw new Error('The requested Typst source is not a workspace file')
  for (const path of filePaths) {
    createTylinaMcpDisplayRelativePath(rootPath, path)
    if (!snapshot.files[path] && !snapshot.resources[path]) throw new Error('The Agent workspace contains an unloaded file')
  }
  const workspace = createWorkspaceState({ rootPath, mainFilePath, rootAccess: 'memory', filePaths,
    files: Object.fromEntries(Object.entries(snapshot.files).map(([path, file]) => [path, file.contents])),
    resources: snapshot.resources })
  return { ...result, workspace, mainFileSha256: await sha256(snapshot.files[mainFilePath].contents) }
}
