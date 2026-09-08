import { decodedBase64ByteLength } from '@tylina/editor-host/base64'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { createWorkspacePathChild } from '@tylina/editor-host/workspace-path'
import { gitBlobId, type GitFile } from '@tylina/repository'
import { addFiles, decodeBase64, WORKSPACE_FILE_LIMIT, WORKSPACE_SIZE_LIMIT, type ImportedFile } from '../workspace/bytes'
import { validateWorkspace } from '../workspace/model'

/** Replace only Git-owned paths; ignored working files survive, and collisions fail before publication. */
export async function materializeGitFiles(current: PersistedWorkspaceRecord, previous: GitFile[], files: GitFile[],
  read: (oid: string) => Promise<Uint8Array<ArrayBuffer>>, signal: AbortSignal): Promise<PersistedWorkspaceRecord> {
  const next = structuredClone(current)
  const absolute = (path: string) => createWorkspacePathChild({ rootPath: current.rootPath, relativePath: path })
  for (const file of previous) { const path = absolute(file.path); delete next.files[path]; delete next.resources[path] }
  // Directories are view metadata. Rebuild those owned by Git while retaining unrelated empty folders.
  const ownedFolders = new Set(previous.flatMap(({ path }) => {
    const segments = path.split('/')
    return segments.slice(0, -1).map((_, index) => absolute(segments.slice(0, index + 1).join('/')))
  }))
  next.folders = next.folders?.filter((folder) => !ownedFolders.has(folder)) ?? []
  if (files.length > WORKSPACE_FILE_LIMIT) throw new Error('The merged workspace exceeds the file limit')
  let size = Object.values(next.files).reduce((total, file) => total + new TextEncoder().encode(file.contents).length, 0)
    + Object.values(next.resources).reduce((total, resource) => total + decodedBase64ByteLength(resource.contentsBase64!), 0)
  const additions: ImportedFile[] = []
  for (const file of files) {
    signal.throwIfAborted()
    const path = absolute(file.path)
    if (next.files[path] || next.resources[path]) {
      const bytes = next.files[path] ? new TextEncoder().encode(next.files[path].contents) : decodeBase64(next.resources[path].contentsBase64!)
      if (await gitBlobId(bytes) !== file.sha) throw new Error(`An untracked file would be overwritten: ${file.path}`)
      continue
    }
    const bytes = await read(file.sha)
    size += bytes.length
    if (size > WORKSPACE_SIZE_LIMIT) throw new Error('The merged workspace exceeds the size limit')
    additions.push({ path: file.path, bytes })
  }
  addFiles(next, current.rootPath, additions)
  next.filePaths = [...Object.keys(next.files), ...Object.keys(next.resources)].sort()
  if (next.filePaths.length > WORKSPACE_FILE_LIMIT) throw new Error('The merged workspace exceeds the file limit')
  if (next.mainFilePath && !next.files[next.mainFilePath]) next.mainFilePath = null
  if (next.activeSourceFilePath && !next.files[next.activeSourceFilePath]) next.activeSourceFilePath = next.mainFilePath
  next.diskRevision = crypto.randomUUID()
  validateWorkspace(next)
  signal.throwIfAborted()
  return next
}
