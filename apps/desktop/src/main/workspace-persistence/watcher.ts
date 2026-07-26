import { watch, type FSWatcher } from 'node:fs'
import { isAbsolute, relative, resolve, sep } from 'node:path'

import { normalizeAtomicFileWatchPath } from './atomic-file'

export interface WorkspaceFolderWatcher {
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
  watchPath = watch
}: {
  rootPath: string
  onInvalidate: (changedPaths: string[] | null) => void
  debounceMs?: number
  watchPath?: WatchPath
}): WorkspaceFolderWatcher {
  let closed = false
  let timeoutId: ReturnType<typeof setTimeout> | null = null
  let hasUnknownChangedPath = false
  const changedPaths = new Set<string>()
  const normalizedRootPath = resolve(rootPath)
  const scheduleInvalidate = (filename: string | Buffer | null): void => {
    const changedPath = resolveWorkspaceWatchPath(normalizedRootPath, filename)
    if (changedPath) {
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
        const paths = hasUnknownChangedPath ? null : [...changedPaths].sort()
        changedPaths.clear()
        hasUnknownChangedPath = false
        onInvalidate(paths)
      }
    }, debounceMs)
  }

  let watcher: Pick<FSWatcher, 'close' | 'on'> | null = null
  try {
    watcher = watchPath(rootPath, { recursive: true }, (_eventType, filename) => {
      scheduleInvalidate(filename)
    })
    watcher.on('error', () => scheduleInvalidate(null))
  } catch {
    scheduleInvalidate(null)
  }

  return {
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
    }
  }
}

function resolveWorkspaceWatchPath(
  rootPath: string,
  filename: string | Buffer | null
): string | null {
  if (filename === null) return null
  const value = filename.toString()
  if (!value) return null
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
