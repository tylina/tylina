import { decodeEditableUtf8Text } from '@tylina/editor-host/workspace-text-content'
import { imageMimeTypeForFileName } from '@tylina/editor-host/image-types'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { childPath, ensureParents, entryExists } from './model'

export const FILE_SIZE_LIMIT = 64 * 1024 * 1024
export const WORKSPACE_SIZE_LIMIT = 128 * 1024 * 1024
export const WORKSPACE_FILE_LIMIT = 4096
export interface ImportedFile { path: string; bytes: Uint8Array }

export function createByteResource(path: string, bytes: Uint8Array): PersistedWorkspaceRecord['resources'][string] {
  return { path, contentsBase64: encodeBase64(bytes),
    kind: imageMimeTypeForFileName(path) ? 'image' :
      ['.otf', '.ttf', '.ttc', '.woff', '.woff2'].some((ext) => path.toLowerCase().endsWith(ext)) ? 'font' : 'other' }
}

export function encodeBase64(bytes: Uint8Array): string {
  const chunks: string[] = []
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 0x8000)))
  }
  return btoa(chunks.join(''))
}

export function decodeBase64(value: string): Uint8Array<ArrayBuffer> {
  if (value.length > Math.ceil(FILE_SIZE_LIMIT / 3) * 4) throw new Error('The resource exceeds 64 MB')
  const decoded = atob(value)
  return Uint8Array.from(decoded, (character) => character.charCodeAt(0))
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

export function addFiles(workspace: PersistedWorkspaceRecord, parentPath: string, files: ImportedFile[]) {
  for (const file of files) {
    const path = childPath(workspace, parentPath, file.path)
    if (entryExists(workspace, path)) throw new Error(`A file or folder already exists: ${file.path}`)
    if (file.bytes.length > FILE_SIZE_LIMIT) throw new Error('The file exceeds 64 MB')
    ensureParents(workspace, path)
    const text = decodeEditableUtf8Text(file.bytes, path)
    if (text !== null) workspace.files[path] = { path, contents: text }
    else workspace.resources[path] = createByteResource(path, file.bytes)
  }
  workspace.filePaths = [...Object.keys(workspace.files), ...Object.keys(workspace.resources)].sort()
}
