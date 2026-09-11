import { createAdmittedFileWatcher } from './admitted-file-watcher'
import { watch, type FSWatcher } from 'node:fs'
import { basename, isAbsolute, relative, resolve, sep } from 'node:path'

import { normalizeAtomicFileWatchPath } from './atomic-file'

export interface WorkspaceFolderWatcher {
  ready?: Promise<void>
  close(): void
}

type WatchPath = (
  path: string,
  options: { recursive: true },
  listener: (eventType: string, filename: string | Buffer | null) => void
) => Pick<FSWatcher, 'close' | 'on'>

export function createWorkspaceFolderWatcher({
  rootPath,
  onInvalidate,
  debounceMs = 80,
  watchPath,
  filePaths = []
}: {
  rootPath: string
  onInvalidate: (changedPaths: string[] | null) => void
  debounceMs?: number
  watchPath?: WatchPath
  filePaths?: readonly string[]
}): WorkspaceFolderWatcher {
  let closed = false
  let timeoutId: ReturnType<typeof setTimeout> | null = null
  let hasUnknownChangedPath = false
  let hasRootChangedPath = false
  const changedPaths = new Set<string>()
  const normalizedRootPath = resolve(rootPath)
  const scheduleInvalidate = (filename: string | Buffer | null): void => {
    const changedPath = resolveWorkspaceWatchPath(normalizedRootPath, filename)
    if (changedPath === ROOT_CHANGED_PATH) {
      hasRootChangedPath = true
    } else if (changedPath) {
      changedPaths.add(normalizeAtomicFileWatchPath(changedPath))
    } else {
      hasUnknownChangedPath = true
    }
    if (closed || timeoutId !== null) {
      return
    }
    timeoutId = setTimeout(() => {
      timeoutId = null
      if (!closed) {
        const paths =
          hasUnknownChangedPath || (hasRootChangedPath && changedPaths.size === 0)
            ? null
            : [...changedPaths].sort()
        changedPaths.clear()
        hasUnknownChangedPath = false
        hasRootChangedPath = false
        onInvalidate(paths)
      }
    }, debounceMs)
  }

  let watcher: Pick<FSWatcher, 'close' | 'on'> | null = null
  // Linux's recursive Node watcher may retain the old inode after atomic replacement.
  const admitted = !watchPath && (process.platform === 'darwin' || process.platform === 'linux')
    ? createAdmittedFileWatcher({ rootPath, paths: filePaths,
        onInvalidate: path => scheduleInvalidate(relative(normalizedRootPath, path)) })
    : null
  try {
    watcher = (watchPath ?? watch)(rootPath, { recursive: true }, (_eventType, filename) => {
      const path = resolveWorkspaceWatchPath(normalizedRootPath, filename)
      admitted?.refresh(typeof path === 'string' ? normalizeAtomicFileWatchPath(path) : undefined)
      scheduleInvalidate(filename)
    })
    watcher.on('error', () => scheduleInvalidate(null))
  } catch {
    scheduleInvalidate(null)
  }

  return {
    ready: admitted?.ready,
    close() {
      if (closed) {
        return
      }
      closed = true
      if (timeoutId !== null) {
        clearTimeout(timeoutId)
        timeoutId = null
      }
      watcher?.close()
      admitted?.close()
    }
  }
}

const ROOT_CHANGED_PATH = Symbol('root-changed-path')

function resolveWorkspaceWatchPath(
  rootPath: string,
  filename: string | Buffer | null
): string | typeof ROOT_CHANGED_PATH | null {
  if (filename === null) return null
  const value = filename.toString()
  if (!value) return null
  // macOS can report the watched directory's basename when an atomic rename
  // changes the directory itself. Keep it as a root invalidation instead of
  // inventing a same-named child path such as `/workspace/workspace`.
  if (value === basename(rootPath)) return ROOT_CHANGED_PATH
  const path = resolve(rootPath, value)
  const relativePath = relative(rootPath, path)
  if (
    relativePath === '..' ||
    relativePath.startsWith(`..${sep}`) ||
    isAbsolute(relativePath)
  ) {
    return null
  }
  return path
}
