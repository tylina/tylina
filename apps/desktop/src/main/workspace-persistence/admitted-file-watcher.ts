import { watch, type FSWatcher } from 'node:fs'
import { lstat, realpath } from 'node:fs/promises'
import { isAbsolute, relative, sep } from 'node:path'

/** Supplement directory backends for admitted files only: no tree scan, polling or retained file bytes. */
export function createAdmittedFileWatcher({ rootPath, paths, onInvalidate }: {
  rootPath: string
  paths: readonly string[]
  onInvalidate(path: string): void
}): { ready: Promise<void>; refresh(path?: string): void; close(): void } {
  const entries = new Map([...new Set(paths)].map(path => [path, { version: 0, watcher: null as FSWatcher | null }]))
  let closed = false
  const physicalRoot = realpath(rootPath)
  const within = (root: string, path: string) => {
    const value = relative(root, path)
    return value !== '..' && !value.startsWith(`..${sep}`) && !isAbsolute(value)
  }
  async function refreshFile(path: string): Promise<void> {
    const entry = entries.get(path)!
    const version = ++entry.version
    entry.watcher?.close()
    entry.watcher = null
    try {
      if (!within(rootPath, path) || !(await lstat(path)).isFile()) return
      if (!within(await physicalRoot, await realpath(path))) return
      if (closed || entry.version !== version) return
      entry.watcher = watch(path, (event) => {
        if (closed || entry.version !== version) return
        onInvalidate(path)
        // A rename/delete invalidates the inode subscription; reattach if the path was replaced.
        if (event === 'rename') void refreshFile(path)
      })
      entry.watcher.on('error', () => {
        if (!closed && entry.version === version) {
          entry.watcher?.close()
          entry.watcher = null
          onInvalidate(path)
        }
      })
    } catch (error) {
      if (!closed && entry.version === version && !isMissing(error)) onInvalidate(path)
    }
  }
  const ready = (async () => {
    await physicalRoot
    for (const path of entries.keys()) { if (closed) break; await refreshFile(path) }
  })()
  return {
    ready,
    refresh(changedPath) {
      if (closed) return
      for (const path of entries.keys()) {
        if (!changedPath || within(changedPath, path)) void refreshFile(path)
      }
    },
    close() {
      closed = true
      for (const entry of entries.values()) entry.watcher?.close()
      entries.clear()
    }
  }
}

function isMissing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error &&
    (error.code === 'ENOENT' || error.code === 'ENOTDIR')
}
