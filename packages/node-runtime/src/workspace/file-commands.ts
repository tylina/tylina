import { createHash } from 'node:crypto'
import { posix } from 'node:path'
import { decodeEditableUtf8Text } from '@tylina/editor-host/workspace-text-content'
import { createNodeWorkspaceFileSystem } from './file-system'
import { requireWorkspaceRelativePath } from './paths'
import { commitProjectSnapshot, WorkspaceVersionConflict } from './commit'
import { readProjectFile, workspaceSizeLimit, fileSizeLimit, type DiskSnapshot } from './snapshot'

export interface NodeWorkspaceFileChange { file: string; expectedSha256: string | null; bytes: Uint8Array<ArrayBuffer> | null }
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

/** A disk-backed command owner. Only requested files and their parent metadata enter a transaction. */
export function createNodeWorkspaceFileCommands(root: string) {
  const fs = createNodeWorkspaceFileSystem(root)
  let closed = false, tail = Promise.resolve()
  const serialize = <T>(work: () => Promise<T>) => {
    const result = tail.then(() => { if (closed) throw new Error('Workspace commands are closed'); return work() })
    tail = result.then(() => undefined, () => undefined)
    return result
  }
  const apply = (changes: NodeWorkspaceFileChange[], signal?: AbortSignal) => serialize(async () => {
    signal?.throwIfAborted()
    if (!changes.length || changes.length > 4096) throw new Error('Supply 1–4096 file changes')
    const before: DiskSnapshot = { files: new Map(), folders: new Set(), revision: '' }
    const desired: DiskSnapshot = { files: new Map(), folders: new Set(), revision: '' }
    const seen = new Set<string>()
    let bytes = 0
    for (const change of changes) {
      const file = requireWorkspaceRelativePath(change.file)
      if (seen.has(file)) throw new Error('A file can appear only once in a transaction')
      seen.add(file)
      const metadata = await fs.stat(file, signal)
      const size = change.bytes?.byteLength ?? 0
      bytes += (metadata?.size ?? 0) + size
      if (size > fileSizeLimit || bytes > workspaceSizeLimit) throw new Error('The file transaction exceeds its memory budget')
      const previous = await readProjectFile(root, file)
      signal?.throwIfAborted()
      if ((previous?.hash ?? null) !== change.expectedSha256) throw new WorkspaceVersionConflict()
      if (previous) before.files.set(file, previous)
      if (change.bytes) {
        const contents = Buffer.from(change.bytes)
        desired.files.set(file, { bytes: contents, hash: hash(contents), mode: previous?.mode ?? 0o666, version: '' })
        for (let directory = posix.dirname(file); directory !== '.'; directory = posix.dirname(directory)) {
          desired.folders.add(directory)
          const entry = await fs.stat(directory, signal)
          if (entry) {
            if (entry.kind !== 'directory') throw new Error('A parent path is not a directory')
            before.folders.add(directory)
          }
        }
      }
    }
    await commitProjectSnapshot(root, before, desired, signal)
    return { applied: true, saved: true, storage: 'filesystem' as const,
      files: changes.map(({ file }) => ({ file, sha256: desired.files.get(file)?.hash ?? null })) }
  })
  return {
    listPage: (directory = '', page: { cursor?: string; limit: number }, signal?: AbortSignal) => serialize(async () => {
      const result = await fs.readDirectoryPage!(directory, page, signal)
      return { files: result.entries.map(({ name, kind }) => ({
        file: posix.join(directory, name), kind: kind === 'directory' ? 'directory' as const : 'unloaded' as const
      })), nextCursor: result.nextCursor }
    }),
    list: (directory = '', signal?: AbortSignal) => serialize(async () =>
      (await fs.readDirectory(directory, signal)).map(({ name, kind }) => ({
        file: posix.join(directory, name), kind: kind === 'directory' ? 'directory' as const : 'unloaded' as const
      }))),
    read: (file: string, signal?: AbortSignal) => serialize(async () => {
      signal?.throwIfAborted()
      const contents = await fs.readFile(requireWorkspaceRelativePath(file), signal)
      if (!contents) throw new Error('The requested workspace file does not exist')
      return { file, bytes: contents.bytes, sha256: hash(contents.bytes), text: decodeEditableUtf8Text(contents.bytes, file) }
    }),
    async writeText(file: string, contents: string, expectedSha256: string | null, signal?: AbortSignal) {
      const bytes = new TextEncoder().encode(contents)
      const receipt = await apply([{ file, bytes, expectedSha256 }], signal)
      return { ...receipt, file, sha256: hash(bytes), lineEndingNormalized: false }
    },
    apply,
    async close() { closed = true; await tail }
  }
}
