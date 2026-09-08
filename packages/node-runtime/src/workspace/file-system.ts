import { lstat, opendir } from 'node:fs/promises'
import { posix } from 'node:path'
import type { WorkspaceFileSystem } from '@tylina/editor-host/workspace-file-system'
import { checkWorkspacePath, excludedWorkspaceDirectories, isFileError, nativeWorkspacePath } from './paths'
import { fileVersion, readProjectFile } from './snapshot'
import { readNodeDirectoryPage } from './directory-page'

/** Native adapter: path containment stays here; consumers never see host paths. */
export function createNodeWorkspaceFileSystem(root: string): WorkspaceFileSystem {
  const native = (path: string) => path ? nativeWorkspacePath(root, path) : root
  return {
    async stat(path, signal) {
      signal?.throwIfAborted(); await checkWorkspacePath(root, path || undefined)
      const info = await lstat(native(path), { bigint: true }).catch((error) => { if (isFileError(error, 'ENOENT')) return null; throw error })
      if (!info) return null
      return { kind: info.isDirectory() ? 'directory' : 'file', version: fileVersion(info), size: Number(info.size), mode: Number(info.mode) & 0o777 }
    },
    async readDirectory(path, signal) {
      await checkWorkspacePath(root, path || undefined)
      const entries = []
      for await (const entry of await opendir(native(path))) {
        signal?.throwIfAborted()
        if (excludedWorkspaceDirectories.has(entry.name) || (!entry.isFile() && !entry.isDirectory())) continue
        if (entries.length >= 4096) throw new Error('The requested directory exceeds 4096 entries')
        const info = await this.stat(posix.join(path, entry.name), signal)
        if (info) entries.push({ ...info, name: entry.name })
      }
      return entries
    },
    readDirectoryPage(path, request, signal) {
      return readNodeDirectoryPage(root, path, request, (child, signal) => this.stat(child, signal), signal)
    },
    async readFile(path, signal) {
      signal?.throwIfAborted()
      const file = await readProjectFile(root, path)
      signal?.throwIfAborted()
      return file ? { bytes: Uint8Array.from(file.bytes), version: file.version,
        ...(file.mode === undefined ? {} : { mode: file.mode & 0o777 }) } : null
    }
  }
}
