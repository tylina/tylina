import { randomUUID } from 'node:crypto'
import { realpath } from 'node:fs/promises'
import { createWorkspaceState } from '@tylina/document-intelligence'
import { createNodeWorkspaceFileSystem } from './file-system'
import { createWorkspacePathExtension, createWorkspacePathRelative } from '@tylina/editor-host/workspace-path'
import type { WorkspaceState } from '@tylina/document-intelligence'

const MAX_MATERIALIZED_RESOURCE_BYTES = 32 * 1024 * 1024

export interface NativeWorkspaceInspection {
  workspace: WorkspaceState | null
  mainFileRelativePath: string | null
  mainFileSha256: string | null
  sourceFileCount: number
  resourceFileCount: number
  materializedResource?: {
    path: string
    bytes: Uint8Array<ArrayBuffer>
  }
}

/** Standalone inspection reads only explicit source paths; directory discovery belongs to file.list. */
export async function loadTylinaMcpWorkspaceSnapshot({ rootPath, mainFilePath,
  materializedSourceFilePath = mainFilePath, materializedResourceFilePath, sha256, signal
}: { rootPath: string; mainFilePath: string | null; materializedSourceFilePath?: string | null;
  materializedResourceFilePath?: string | null;
  sha256(value: string | Uint8Array): string; signal?: AbortSignal
}): Promise<NativeWorkspaceInspection> {
  signal?.throwIfAborted()
  const filesystem = createNodeWorkspaceFileSystem(await realpath(rootPath))
  const filePaths = new Set<string>()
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
  let materializedResource: NativeWorkspaceInspection['materializedResource']
  if (materializedResourceFilePath) {
    const file = createWorkspacePathRelative({ rootPath, path: materializedResourceFilePath })
    if (!file || createWorkspacePathExtension(materializedResourceFilePath).toLowerCase() === '.typ') {
      throw new Error('The requested source document is not a workspace binary file')
    }
    const info = await filesystem.stat(file, signal)
    if (!info || info.kind !== 'file') {
      throw new Error('The requested source document is not a workspace file')
    }
    if (typeof info.size !== 'number' || !Number.isSafeInteger(info.size) || info.size < 0 ||
      info.size > MAX_MATERIALIZED_RESOURCE_BYTES) {
      throw new Error('The source document exceeds the 32 MB input budget')
    }
    const contents = await filesystem.readFile(file, signal)
    if (!contents) throw new Error('The requested source document is not a workspace file')
    if (contents.bytes.byteLength > MAX_MATERIALIZED_RESOURCE_BYTES) {
      throw new Error('The source document exceeds the 32 MB input budget')
    }
    filePaths.add(materializedResourceFilePath)
    materializedResource = {
      path: materializedResourceFilePath,
      bytes: contents.bytes.slice()
    }
  }
  const sourceFileCount = [...filePaths].filter((path) => createWorkspacePathExtension(path).toLowerCase() === '.typ').length
  const result = { mainFileRelativePath: mainFilePath ? relative(mainFilePath) : null,
    sourceFileCount, resourceFileCount: filePaths.size - sourceFileCount }
  if (!mainFilePath || !Object.hasOwn(files, mainFilePath)) {
    return {
      ...result,
      workspace: null,
      mainFileSha256: null,
      ...(materializedResource ? { materializedResource } : {})
    }
  }
  return { ...result, mainFileSha256: sha256(files[mainFilePath]), workspace: createWorkspaceState({
    rootPath, mainFilePath, rootAccess: 'filesystem', diskRevision: randomUUID(), files
  }), ...(materializedResource ? { materializedResource } : {}) }
}
