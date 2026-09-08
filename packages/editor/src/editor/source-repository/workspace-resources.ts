import type { WorkspaceSourceResource } from './types'
import type { WorkspaceSourceRepository } from './workspace-source-repository'
import type { MonacoAtomicLifecycle } from './monaco-undo-adapter'

export function areResourcesEqual(left: WorkspaceSourceResource, right: WorkspaceSourceResource): boolean {
  return left.path === right.path && left.kind === right.kind && left.contentsBase64 === right.contentsBase64
}

export function areResourceMapsEqual(
  left: ReadonlyMap<string, WorkspaceSourceResource>, right: ReadonlyMap<string, WorkspaceSourceResource>
): boolean {
  return left.size === right.size && [...left].every(([path, resource]) => {
    const other = right.get(path)
    return other !== undefined && areResourcesEqual(resource, other)
  })
}

export function createWorkspaceResourceLifecycle(repository: WorkspaceSourceRepository,
  before: ReadonlyMap<string, WorkspaceSourceResource | null>, after: ReadonlyMap<string, WorkspaceSourceResource | null>,
  files?: MonacoAtomicLifecycle): MonacoAtomicLifecycle {
  return {
    preflight(direction) {
      const conflict = files?.preflight(direction)
      if (conflict) return conflict
      const current = repository.getSnapshot().resources
      for (const [path, resource] of direction === 'undo' ? after : before) {
        const actual = current.get(path)
        if (resource ? !actual || !areResourcesEqual(resource, actual) : actual !== undefined) {
          return `Workspace ${direction} resource changed: ${path}`
        }
      }
      if (!files) {
        for (const [path, resource] of direction === 'undo' ? before : after) {
          if (resource && repository.getSnapshot().files.has(path)) return `Workspace ${direction} resource conflicts with source: ${path}`
        }
      }
      return null
    },
    undo() { files?.undo(); repository.stageResourceChanges(before) },
    redo() { files?.redo(); repository.stageResourceChanges(after) }
  }
}
