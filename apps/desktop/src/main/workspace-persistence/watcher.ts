import { watch, type FSWatcher } from 'node:fs'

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
  onInvalidate: () => void
  debounceMs?: number
  watchPath?: WatchPath
}): WorkspaceFolderWatcher {
  let closed = false
  let timeoutId: ReturnType<typeof setTimeout> | null = null
  const scheduleInvalidate = (): void => {
    if (closed || timeoutId !== null) {
      return
    }
    timeoutId = setTimeout(() => {
      timeoutId = null
      if (!closed) {
        onInvalidate()
      }
    }, debounceMs)
  }

  let watcher: Pick<FSWatcher, 'close' | 'on'> | null = null
  try {
    watcher = watchPath(rootPath, { recursive: true }, scheduleInvalidate)
    watcher.on('error', scheduleInvalidate)
  } catch {
    scheduleInvalidate()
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
