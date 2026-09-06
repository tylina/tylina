import type { WorkspaceSourceResource } from './types'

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
