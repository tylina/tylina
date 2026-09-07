import { randomUUID } from 'node:crypto'
import { realpath } from 'node:fs/promises'
import { createWorkspaceState } from '@tylina/document-intelligence'
import { createNodeWorkspaceFileSystem } from '@tylina/node-runtime/workspace'
import { createWorkspacePathChild, createWorkspacePathExtension, createWorkspacePathRelative } from '@tylina/editor-host/workspace-path'
import type { TylinaMcpWorkspaceSnapshot } from '@tylina/agent-tools/ports'

/** Standalone inspection has no editor owner. Discover one directory and read only explicitly requested source. */
export async function loadTylinaMcpWorkspaceSnapshot({ rootPath, mainFilePath,
  materializedSourceFilePath = mainFilePath, sha256, signal
}: { rootPath: string; mainFilePath: string | null; materializedSourceFilePath?: string | null;
  sha256(value: string | Uint8Array): string; signal?: AbortSignal
}): Promise<TylinaMcpWorkspaceSnapshot> {
  signal?.throwIfAborted()
  const filesystem = createNodeWorkspaceFileSystem(await realpath(rootPath))
  const entries = await filesystem.readDirectory('', signal)
  const filePaths = new Set(entries.filter(({ kind }) => kind === 'file').map(({ name }) =>
    createWorkspacePathChild({ rootPath, relativePath: name })))
  const relative = (path: string) => {
    const file = createWorkspacePathRelative({ rootPath, path })
    if (!file || createWorkspacePathExtension(path).toLowerCase() !== '.typ') throw new Error('The requested Typst source is not a workspace file')
    return file
  }
  const files: Record<string, string> = {}
  for (const path of new Set([mainFilePath, materializedSourceFilePath])) {
    if (!path) continue
    const file = await filesystem.readFile(relative(path), signal)
    if (file) { files[path] = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(file.bytes); filePaths.add(path) }
    else if (path !== mainFilePath) throw new Error('The requested Typst source is not a workspace file')
  }
  const sourceFileCount = [...filePaths].filter((path) => createWorkspacePathExtension(path).toLowerCase() === '.typ').length
  const result = { mainFileRelativePath: mainFilePath ? relative(mainFilePath) : null,
    sourceFileCount, resourceFileCount: filePaths.size - sourceFileCount }
  if (!mainFilePath || !Object.hasOwn(files, mainFilePath)) return { ...result, workspace: null, mainFileSha256: null }
  return { ...result, mainFileSha256: sha256(files[mainFilePath]), workspace: createWorkspaceState({
    rootPath, mainFilePath, rootAccess: 'filesystem', diskRevision: randomUUID(), files
  }) }
}
