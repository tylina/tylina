import type {
  WorkspaceFolderChangedEvent
} from '@tylina/editor-host/workspace-persistence'
import { createWorkspaceWatchTarget } from './watch-target'
import type { WorkspaceFolderWatcher } from './watcher'

export interface WorkspaceWatchController {
  watch(
    rootPath: string | null,
    onChanged: (event: WorkspaceFolderChangedEvent) => void,
    filePaths?: readonly string[]
  ): Promise<void>
  invalidate(rootPath: string): void
  dispose(): void
}

export function createWorkspaceWatchController({
  draftsDirPath,
  createFolderWatcher
}: {
  draftsDirPath: string
  createFolderWatcher(options: {
    rootPath: string
    filePaths?: readonly string[]
    onInvalidate: (changedPaths: string[] | null) => void
  }): WorkspaceFolderWatcher
}): WorkspaceWatchController {
  let generation = 0
  let watcher: WorkspaceFolderWatcher | null = null
  let watchedRootPath: string | null = null
  let changeListener: ((event: WorkspaceFolderChangedEvent) => void) | null = null

  const disposeCurrentWatch = (): void => {
    watcher?.close()
    watcher = null
    watchedRootPath = null
    changeListener = null
  }

  return {
    async watch(rootPath, onChanged, filePaths) {
      const requestedGeneration = generation + 1
      generation = requestedGeneration
      disposeCurrentWatch()
      if (!rootPath) return

      const target = await createWorkspaceWatchTarget({ rootPath, draftsDirPath, filePaths })
      if (generation !== requestedGeneration) return
      watchedRootPath = rootPath
      changeListener = onChanged
      const next = createFolderWatcher({
        rootPath: target.watchRootPath,
        filePaths: target.filePaths,
        onInvalidate: (changedPaths) => {
          const event = target.createChangedEvent(changedPaths)
          if (event) onChanged(event)
        }
      })
      watcher = next
      try { await next.ready }
      catch (error) {
        if (generation !== requestedGeneration) return
        disposeCurrentWatch()
        throw error
      }
    },
    invalidate(rootPath) {
      if (watchedRootPath === rootPath) {
        changeListener?.({ rootPath })
      }
    },
    dispose() {
      generation += 1
      disposeCurrentWatch()
    }
  }
}
