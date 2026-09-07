import { useEffect, useRef } from 'react'
import type { WorkspacePersistenceApi } from '@tylina/editor-host/workspace-persistence'
import { isWorkspacePathDescendant } from '@tylina/editor-host/workspace-path'

/** Directory expansion discovers metadata; it never turns browsing into source loading. */
export function useWorkspaceDirectoryLoading(read: WorkspacePersistenceApi['readWorkspaceDirectory'],
  roots: readonly string[], expanded: ReadonlySet<string>) {
  const completed = useRef(new Set<string>())
  const rootsKey = JSON.stringify(roots)
  const directoriesKey = JSON.stringify([...expanded].sort())
  useEffect(() => { completed.current.clear() }, [read, rootsKey])
  useEffect(() => {
    if (!read) return
    const abort = new AbortController()
    const requested = new Set([...(JSON.parse(rootsKey) as string[]), ...(JSON.parse(directoriesKey) as string[])])
    for (const path of completed.current) if (!requested.has(path)) completed.current.delete(path)
    for (const rootPath of JSON.parse(rootsKey) as string[]) {
      const directories = [rootPath, ...(JSON.parse(directoriesKey) as string[]).filter((path) => isWorkspacePathDescendant(path, rootPath))]
      for (const path of directories) {
        if (completed.current.has(path)) continue
        void read({ rootPath, path }, abort.signal).then(() => {
          if (!abort.signal.aborted) completed.current.add(path)
        }).catch(() => { /* The host reports I/O failures. Collapse/expand retries the directory. */ })
      }
    }
    return () => abort.abort()
  }, [read, rootsKey, directoriesKey])
}
