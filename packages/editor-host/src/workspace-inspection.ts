import type { WorkspaceResource } from '@tylina/document-intelligence'
import { isCanonicalVirtualWorkspaceRelativePath } from './virtual-workspace-path'

/** Read-only compiler input. Only already loaded canonical bytes cross the transport; never a directory tree. */
export interface WorkspaceInspectionSnapshot {
  mainFile: string | null
  sourceRevision?: number
  files: Record<string, string>
  resources: Record<string, Pick<WorkspaceResource, 'kind'> & { contentsBase64: string }>
  sourceFileCount: number
  resourceFileCount: number
}
export interface WorkspaceInspectionRequest {
  kind: 'get-workspace-snapshot'
  mainFile: string | null
  sourceFile?: string | null
  resourceFile?: string | null
}
export type WorkspaceInspectionHandler = (request: WorkspaceInspectionRequest, signal?: AbortSignal) => Promise<WorkspaceInspectionSnapshot>

export function normalizeWorkspaceInspectionRequest(value: unknown): WorkspaceInspectionRequest | null {
  const c = record(value)
  if (!c || c.kind !== 'get-workspace-snapshot' || !pathOrNull(c.mainFile) ||
    (c.sourceFile !== undefined && !pathOrNull(c.sourceFile)) ||
    (c.resourceFile !== undefined && !pathOrNull(c.resourceFile))) return null
  return { kind: 'get-workspace-snapshot', mainFile: c.mainFile as string | null,
    ...(c.sourceFile === undefined ? {} : { sourceFile: c.sourceFile as string | null }),
    ...(c.resourceFile === undefined ? {} : { resourceFile: c.resourceFile as string | null }) }
}
export function normalizeWorkspaceInspectionSnapshot(value: unknown): WorkspaceInspectionSnapshot | null {
  const c = record(value)
  if (!c || !pathOrNull(c.mainFile) || !Number.isSafeInteger(c.sourceFileCount) ||
    !Number.isSafeInteger(c.resourceFileCount) || (c.sourceFileCount as number) < 0 || (c.resourceFileCount as number) < 0) return null
  const files = record(c.files), resources = record(c.resources)
  if (!files || !resources || Object.entries(files).some(([path, text]) => !validPath(path) || typeof text !== 'string')) return null
  for (const [path, value] of Object.entries(resources)) {
    const resource = record(value)
    if (!validPath(path) || !resource || typeof resource.contentsBase64 !== 'string' ||
      !['image', 'data', 'bibliography', 'font', 'other'].includes(resource.kind as string) || Object.hasOwn(files, path)) return null
  }
  if (c.sourceRevision !== undefined &&
    (!Number.isSafeInteger(c.sourceRevision) || (c.sourceRevision as number) < 0)) return null
  return { mainFile: c.mainFile as string | null,
    ...(c.sourceRevision === undefined ? {} : { sourceRevision: c.sourceRevision as number }),
    files: files as WorkspaceInspectionSnapshot['files'],
    resources: resources as WorkspaceInspectionSnapshot['resources'],
    sourceFileCount: c.sourceFileCount as number, resourceFileCount: c.resourceFileCount as number }
}
function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}
function validPath(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 8192 && isCanonicalVirtualWorkspaceRelativePath(value)
}
function pathOrNull(value: unknown): boolean { return value === null || validPath(value) }
