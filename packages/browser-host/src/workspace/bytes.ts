import { requireWorkspaceEntryMode } from '@tylina/editor-host/workspace-entry-modes'
import { decodeEditableUtf8Text } from '@tylina/editor-host/workspace-text-content'
import { imageMimeTypeForFileName } from '@tylina/editor-host/image-types'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { childPath, ensureParents, entryExists } from './model'
import { encodeBase64 } from '@tylina/editor-host/base64'
export { encodeBase64, decodeBase64 } from '@tylina/editor-host/base64'

export const FILE_SIZE_LIMIT = 64 * 1024 * 1024
export const WORKSPACE_SIZE_LIMIT = 128 * 1024 * 1024
export const WORKSPACE_FILE_LIMIT = 4096
export interface ImportedFile { path: string; bytes: Uint8Array; mode?: number }

export function createByteResource(path: string, bytes: Uint8Array): PersistedWorkspaceRecord['resources'][string] {
  return { path, contentsBase64: encodeBase64(bytes),
    kind: imageMimeTypeForFileName(path) ? 'image' :
      ['.otf', '.ttf', '.ttc', '.woff', '.woff2'].some((ext) => path.toLowerCase().endsWith(ext)) ? 'font' : 'other' }
}

export async function readFiles(files: File[]): Promise<ImportedFile[]> {
  if (files.length > WORKSPACE_FILE_LIMIT) throw new Error('The workspace exceeds 4096 files')
  if (files.some((file) => file.size > FILE_SIZE_LIMIT) ||
    files.reduce((size, file) => size + file.size, 0) > WORKSPACE_SIZE_LIMIT) {
    throw new Error('Import is limited to 64 MB per file and 128 MB per workspace')
  }
  // Sequential reads keep temporary buffers bounded when importing font folders.
  const result: ImportedFile[] = []
  for (const file of files) result.push({
    path: file.webkitRelativePath || file.name,
    bytes: new Uint8Array(await file.arrayBuffer())
  })
  return result
}

export function addFiles(workspace: PersistedWorkspaceRecord, parentPath: string, files: ImportedFile[], options?: { materialize: true }) {
  for (const file of files) {
    const path = childPath(workspace, parentPath, file.path)
    if (workspace.files[path] || workspace.resources[path] || workspace.folders?.includes(path) ||
      (!options?.materialize && entryExists(workspace, path))) throw new Error(`A file or folder already exists: ${file.path}`)
    if (file.bytes.length > FILE_SIZE_LIMIT) throw new Error('The file exceeds 64 MB')
    if (file.mode !== undefined) workspace.entryModes = { ...workspace.entryModes, [path]: requireWorkspaceEntryMode(file.mode) }
    ensureParents(workspace, path)
    const text = decodeEditableUtf8Text(file.bytes, path)
    if (text !== null) workspace.files[path] = { path, contents: text }
    else workspace.resources[path] = createByteResource(path, file.bytes)
  }
  workspace.filePaths = [...new Set([...workspace.filePaths ?? [], ...Object.keys(workspace.files), ...Object.keys(workspace.resources)])].sort()
}
