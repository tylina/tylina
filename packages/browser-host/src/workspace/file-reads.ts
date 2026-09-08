import { sha256 } from '@tylina/agent-tools/crypto'
import type { WorkerTransportOptions } from '@tylina/document-intelligence/protocol'
import type { WorkspaceDirectoryEntry } from '@tylina/editor-host/workspace-file-system'
import type { WorkspacePersistenceApi } from '@tylina/editor-host/workspace-persistence'
import { createWorkspacePathBasename, createWorkspacePathParent } from '@tylina/editor-host/workspace-path'
import type { BrowserWorkspaceStore } from './store'
import { decodeBase64 } from './bytes'
import { requireWorkspacePath } from './model'

/** Host reads admit only the requested file or direct-child metadata. The editor owns edits. */
export function createBrowserWorkspaceReads(store: Pick<BrowserWorkspaceStore, 'read'>,
  resolveFiles: NonNullable<WorkerTransportOptions['resolveFiles']>, lifetime: AbortSignal,
  resolveDirectory?: (rootPath: string, path: string, signal?: AbortSignal, refresh?: boolean) => Promise<void>
): Pick<WorkspacePersistenceApi, 'readWorkspaceFile' | 'readWorkspaceDirectoryEntries'> {
  const read = async (rootPath: string, path: string, signal: AbortSignal) => {
    signal.throwIfAborted()
    const record = await store.read(rootPath)
    signal.throwIfAborted()
    if (!record) throw new Error('The workspace is no longer available')
    requireWorkspacePath(record, path)
    return record
  }
  return {
    async readWorkspaceFile({ rootPath, path }, signal) {
      signal = AbortSignal.any([lifetime, ...signal ? [signal] : []])
      let record = await read(rootPath, path, signal)
      if (!record.files[path] && record.resources[path]?.contentsBase64 === undefined) {
        await resolveFiles(rootPath, [path], signal)
        record = await read(rootPath, path, signal)
      }
      const bytes = record.files[path] ? new TextEncoder().encode(record.files[path].contents)
        : record.resources[path]?.contentsBase64 !== undefined ? decodeBase64(record.resources[path].contentsBase64!) : null
      if (bytes === null) return null
      const version = await sha256(bytes)
      signal.throwIfAborted()
      return { bytes, version, mode: record.fileModes?.[path] }
    },
    async readWorkspaceDirectoryEntries({ rootPath, path }, signal) {
      signal = AbortSignal.any([lifetime, ...signal ? [signal] : []])
      let record = await read(rootPath, path, signal)
      if (resolveDirectory) {
        await resolveDirectory(rootPath, path, signal)
        record = await read(rootPath, path, signal)
      }
      const entries = new Map<string, WorkspaceDirectoryEntry>()
      const add = (child: string, kind: WorkspaceDirectoryEntry['kind']) => {
        if (child === path || createWorkspacePathParent(child) !== path) return
        entries.set(child, { name: createWorkspacePathBasename(child), kind, version: '', mode: kind === 'file' ? record.fileModes?.[child] : undefined })
        if (entries.size > 4096) throw new Error('The requested directory exceeds 4096 entries')
      }
      for (const child of record.folders ?? []) add(child, 'directory')
      for (const child of record.filePaths ?? []) add(child, 'file')
      for (const child of Object.keys(record.files)) add(child, 'file')
      for (const child of Object.keys(record.resources)) add(child, 'file')
      return [...entries.values()]
    }
  }
}
