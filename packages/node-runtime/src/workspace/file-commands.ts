import { requireWorkspaceEntryMode } from '@tylina/editor-host/workspace-entry-modes'
import { createHash } from 'node:crypto'
import { posix } from 'node:path'
import { decodeEditableUtf8Text } from '@tylina/editor-host/workspace-text-content'
import { createNodeWorkspaceFileSystem } from './file-system'
import { requireWorkspaceRelativePath } from './paths'
import { commitProjectSnapshot, WorkspaceVersionConflict } from './commit'
import { readProjectFile, workspaceSizeLimit, fileSizeLimit, type DiskSnapshot } from './snapshot'

export interface NodeWorkspaceDirectoryChange { directory: string; expected: boolean; next: boolean; creationMode?: number }
export interface NodeWorkspaceFileChange { file: string; expectedVersion: string | null; bytes: Uint8Array<ArrayBuffer> | null; creationMode?: number }
type NodeWorkspaceApplyContext = readonly NodeWorkspaceDirectoryChange[] | number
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
  const apply = (
    changes: NodeWorkspaceFileChange[],
    signal?: AbortSignal,
    directoriesOrSourceRevision: NodeWorkspaceApplyContext = []
  ) => serialize(async () => {
    // Agent file tools may supply their editor revision in this position. Native files already
    // use byte-exact per-file versions; directory transactions supply the directory changes.
    const directories = typeof directoriesOrSourceRevision === 'number'
      ? []
      : directoriesOrSourceRevision
    signal?.throwIfAborted()
    if (!changes.length && !directories.length || changes.length + directories.length > 4096) throw new Error('Supply 1–4096 file or directory changes')
    const before: DiskSnapshot = { files: new Map(), folders: new Set(), revision: '' }
    const desired: DiskSnapshot = { files: new Map(), folders: new Set(), folderModes: new Map(), revision: '' }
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
      if ((previous?.hash ?? null) !== change.expectedVersion) throw new WorkspaceVersionConflict()
      if (previous) before.files.set(file, previous)
      if (change.bytes) {
        const contents = Buffer.from(change.bytes)
        desired.files.set(file, { bytes: contents, hash: hash(contents), mode: previous?.mode ?? 0o666, creationMode: change.creationMode === undefined ? undefined : requireWorkspaceEntryMode(change.creationMode), version: '' })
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
    for (const change of directories) {
      const path = requireWorkspaceRelativePath(change.directory)
      if (seen.has(path)) throw new Error('A path can appear only once in a transaction')
      seen.add(path)
      const actual = await fs.stat(path, signal)
      if (actual ? actual.kind !== 'directory' || !change.expected : change.expected) throw new WorkspaceVersionConflict()
      if (change.expected) before.folders.add(path)
      if (change.next) desired.folders.add(path)
      else desired.folders.delete(path)
      if (change.creationMode !== undefined) desired.folderModes!.set(path, requireWorkspaceEntryMode(change.creationMode))
      for (let parent = posix.dirname(path); parent !== '.'; parent = posix.dirname(parent)) {
        const actual = await fs.stat(parent, signal)
        if (actual) {
          if (actual.kind !== 'directory') throw new Error('A parent path is not a directory')
          before.folders.add(parent)
        }
        if (!directories.some(change => change.directory === parent && !change.next)) desired.folders.add(parent)
      }
    }
    await commitProjectSnapshot(root, before, desired, signal)
    return { applied: true, saved: true, storage: 'filesystem' as const,
      files: changes.map(({ file }) => ({ file, version: desired.files.get(file)?.hash ?? null })) }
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
      return { file, bytes: contents.bytes, version: hash(contents.bytes), text: decodeEditableUtf8Text(contents.bytes, file) }
    }),
    async writeText(file: string, contents: string, expectedVersion: string | null, signal?: AbortSignal) {
      const bytes = new TextEncoder().encode(contents)
      const receipt = await apply([{
        file,
        bytes,
        expectedVersion
      }], signal)
      return { ...receipt, file, version: hash(bytes), lineEndingNormalized: false }
    },
    async writeImport(request: {
      file: string
      contents: string
      expectedVersion: string | null
      resources: Array<{
        file: string
        bytes: Uint8Array<ArrayBuffer>
        resourceKind: 'image' | 'data' | 'bibliography' | 'font' | 'other'
      }>
    }, signal?: AbortSignal) {
      const sourceBytes = new TextEncoder().encode(request.contents)
      return apply([
        {
          file: request.file,
          bytes: sourceBytes,
          expectedVersion: request.expectedVersion
        },
        ...request.resources.map((resource) => ({
          file: resource.file,
          bytes: resource.bytes,
          expectedVersion: null
        }))
      ], signal)
    },
    apply,
    async close() { closed = true; await tail }
  }
}
