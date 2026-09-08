import type { MonacoAtomicLifecycle } from './monaco-undo-adapter'
import type { WorkspaceSourceRepository } from './workspace-source-repository'
import { createWorkspacePathRelative, createWorkspacePathParent } from '@tylina/editor-host/workspace-path'

export function assertWorkspaceFolders(rootPath: string, folders: readonly string[], files: Iterable<string>): void {
  const filePaths = new Set(files)
  for (const folder of folders) {
    if (!createWorkspacePathRelative({ rootPath, path: folder })) throw new Error('A workspace directory escapes its root')
    for (let parent = folder; parent !== rootPath; parent = createWorkspacePathParent(parent)) {
      if (filePaths.has(parent)) throw new Error('A workspace file occupies a directory path')
      const next = createWorkspacePathParent(parent)
      if (next === parent) break
    }
  }
}

export function firstChangedFolder(before: readonly string[], after: readonly string[]): string | null {
  const previous = new Set(before), next = new Set(after)
  return [...new Set([...before, ...after])].find(path => previous.has(path) !== next.has(path)) ?? null
}

export function equalWorkspaceFolders(left: readonly string[], right: readonly string[]): boolean {
  const paths = new Set(left)
  return paths.size === new Set(right).size && right.every(path => paths.has(path))
}

/** Directory metadata participates in the same atomic history element as its admitted text/resources. */
export function createWorkspaceFolderLifecycle(repository: WorkspaceSourceRepository,
  before: readonly string[], after: readonly string[], files: MonacoAtomicLifecycle): MonacoAtomicLifecycle {
  const previous = new Set(before), next = new Set(after)
  const changed = [...new Set([...before, ...after])].filter(path => previous.has(path) !== next.has(path))
  const apply = (target: ReadonlySet<string>) => {
    const folders = new Set(repository.getSnapshot().folders)
    for (const path of changed) { if (target.has(path)) folders.add(path); else folders.delete(path) }
    repository.stageFolders([...folders])
  }
  return {
    preflight(direction) {
      const conflict = files.preflight(direction)
      if (conflict) return conflict
      const current = new Set(repository.getSnapshot().folders), expected = direction === 'undo' ? next : previous
      for (const path of changed) {
        if (current.has(path) !== expected.has(path)) return `Workspace ${direction} directory changed: ${path}`
      }
      return null
    },
    undo() { files.undo(); apply(previous) },
    redo() { files.redo(); apply(next) }
  }
}
