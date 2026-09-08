import { extname } from 'node:path'
import { realpath } from 'node:fs/promises'
import { createNodeWorkspaceFileSystem } from '@tylina/node-runtime/workspace'
import { createWorkspacePathRelative } from '@tylina/editor-host/workspace-path'
import { decodeEditableUtf8Text } from '@tylina/editor-host/workspace-text-content'

export type WorkspaceFileEntry = { path: string; kind: 'text'; contents?: string; mode?: number } |
  { path: string; kind: 'resource'; contentsBase64?: string; mode?: number }

/** Reuse the bounded, version-checked Node filesystem reader. Unloaded entries remain metadata only. */
export function createWorkspaceEntryReader(rootPath: string) {
  let filesystem: Promise<ReturnType<typeof createNodeWorkspaceFileSystem>> | undefined
  return async (path: string, materialized: boolean): Promise<WorkspaceFileEntry | null> => {
    const relative = createWorkspacePathRelative({ rootPath, path })
    if (!relative) throw new Error('Workspace file is outside its root')
    const binary = KNOWN_BINARY_EXTENSIONS.has(extname(path).toLowerCase())
    if (!materialized) return { path, kind: binary ? 'resource' : 'text' }
    const fs = await (filesystem ??= realpath(rootPath).then(createNodeWorkspaceFileSystem))
    const file = await fs.readFile(relative)
    if (!file) return null
    const contents = binary ? null : decodeEditableUtf8Text(file.bytes, path)
    return contents === null ? { path, mode: file.mode, kind: 'resource', contentsBase64: Buffer.from(file.bytes.buffer, file.bytes.byteOffset, file.bytes.byteLength).toString('base64') }
      : { path, kind: 'text', contents, mode: file.mode }
  }
}

const KNOWN_BINARY_EXTENSIONS = new Set([
  '.7z',
  '.avif',
  '.avi',
  '.bin',
  '.bmp',
  '.class',
  '.dll',
  '.dmg',
  '.doc',
  '.docx',
  '.eot',
  '.exe',
  '.gif',
  '.gz',
  '.ico',
  '.jar',
  '.jpeg',
  '.jpg',
  '.mov',
  '.mp3',
  '.mp4',
  '.o',
  '.obj',
  '.otf',
  '.pdf',
  '.png',
  '.ppt',
  '.pptx',
  '.rar',
  '.so',
  '.tar',
  '.tgz',
  '.ttf',
  '.wav',
  '.webp',
  '.woff',
  '.woff2',
  '.xls',
  '.xlsx',
  '.zip'
])
