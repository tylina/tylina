import type { MonacoAtomicLifecycle } from './monaco-undo-adapter'
import type { WorkspaceSourceRepository } from './workspace-source-repository'

/** Restore permissions only for this history element's changed paths. */
export function createWorkspaceEntryModeLifecycle(repository: WorkspaceSourceRepository,
  before: Readonly<Record<string, number>>, after: Readonly<Record<string, number>>,
  files: MonacoAtomicLifecycle): MonacoAtomicLifecycle {
  const paths = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(path => before[path] !== after[path])
  const apply = (target: Readonly<Record<string, number>>) => {
    const modes = { ...repository.getSnapshot().entryModes }
    for (const path of paths) {
      if (target[path] === undefined) delete modes[path]
      else modes[path] = target[path]
    }
    repository.stageEntryModes(modes)
  }
  return {
    preflight(direction) {
      const conflict = files.preflight(direction)
      if (conflict) return conflict
      const current = repository.getSnapshot().entryModes ?? {}, expected = direction === 'undo' ? after : before
      for (const path of paths) if (current[path] !== expected[path]) return `Workspace ${direction} permissions changed: ${path}`
      return null
    },
    undo() { files.undo(); apply(before) },
    redo() { files.redo(); apply(after) }
  }
}
