import { lstat, readdir } from 'node:fs/promises'
import { posix } from 'node:path'
import type { WorkspaceFileSystem } from '@tylina/editor-host/workspace-file-system'
import { checkWorkspacePath, excludedWorkspaceDirectories, isFileError, nativeWorkspacePath } from './paths'
import { fileVersion, readProjectFile } from './snapshot'

/** Native adapter: path containment stays here; consumers never see host paths. */
export function createNodeWorkspaceFileSystem(root: string): WorkspaceFileSystem {
  const native = (path: string) => path ? nativeWorkspacePath(root, path) : root
  return {
    async stat(path, signal) {
      signal?.throwIfAborted(); await checkWorkspacePath(root, path || undefined)
      const info = await lstat(native(path), { bigint: true }).catch((error) => { if (isFileError(error, 'ENOENT')) return null; throw error })
      if (!info) return null
      return { kind: info.isDirectory() ? 'directory' : 'file', version: fileVersion(info), size: Number(info.size) }
    },
    async readDirectory(path, signal) {
      await checkWorkspacePath(root, path || undefined)
      const entries = []
      for (const entry of await readdir(native(path), { withFileTypes: true })) {
        signal?.throwIfAborted()
        if (excludedWorkspaceDirectories.has(entry.name) || (!entry.isFile() && !entry.isDirectory())) continue
        const info = await this.stat(posix.join(path, entry.name), signal)
        if (info) entries.push({ ...info, name: entry.name })
      }
      return entries
    },
    async readFile(path, signal) {
      signal?.throwIfAborted()
      const file = await readProjectFile(root, path)
      signal?.throwIfAborted()
      return file ? { bytes: Uint8Array.from(file.bytes), version: file.version } : null
    }
  }
}
