import {
  createWorkspacePathBasename,
  createWorkspacePathChild,
  createWorkspacePathKey,
  createWorkspacePathParent,
  isWorkspacePathDescendant
} from '@tylina/editor-host/workspace-path'
import {
  isCanonicalVirtualWorkspaceRelativePath
} from '@tylina/editor-host/virtual-workspace-path'

export {
  createWorkspacePathBasename,
  createWorkspacePathParent
}

export const TYLINA_WORKSPACE_ENTRY_DRAG_TYPE = 'application/x-tylina-workspace-entry'

export type WorkspaceTreeEditRequest =
  | { kind: 'create-file'; parentPath: string; depth: number }
  | { kind: 'create-folder'; parentPath: string; depth: number }
  | { kind: 'rename'; path: string; parentPath: string; depth: number; initialName: string }

export interface WorkspaceInternalDragPayload {
  rootPath: string
  path: string
  relativePath: string
  name: string
  kind: 'file' | 'folder'
}

export interface WorkspaceTreeNameEntry {
  path: string
  name: string
}

export interface WorkspaceTreePositionEntry {
  path: string
  kind: 'file' | 'folder'
}

export function resolveWorkspaceTreeEditName({
  kind,
  value
}: {
  kind: WorkspaceTreeEditRequest['kind']
  value: string
}): string | null {
  return isSafeWorkspaceEntryName(value) ? value : null
}

export function resolveWorkspaceTreeCommitName({
  request,
  value,
  entries
}: {
  request: WorkspaceTreeEditRequest
  value: string
  entries: WorkspaceTreeNameEntry[]
}): string | null {
  const name = resolveWorkspaceTreeEditName({ kind: request.kind, value })
  if (!name || (request.kind === 'rename' && name === request.initialName)) {
    return null
  }

  const editingPath = request.kind === 'rename' ? createWorkspacePathKey(request.path) : null
  const candidatePath = createWorkspacePathKey(createWorkspacePathChild({
    rootPath: request.parentPath,
    relativePath: name
  }))
  const hasSiblingCollision = entries.some((entry) =>
    createWorkspacePathKey(entry.path) !== editingPath &&
    createWorkspacePathKey(entry.path) === candidatePath
  )
  return hasSiblingCollision ? null : name
}

export function resolveWorkspaceTreeCreateEditorIndex({
  request,
  entries
}: {
  request: WorkspaceTreeEditRequest | null
  entries: WorkspaceTreePositionEntry[]
}): number | null {
  if (!request || request.kind === 'rename') return null

  const parentPath = request.parentPath
  const parentPathKey = createWorkspacePathKey(parentPath)
  if (request.kind === 'create-folder') {
    const firstDirectFileIndex = entries.findIndex((entry) =>
      entry.kind === 'file' &&
      createWorkspacePathKey(createWorkspacePathParent(entry.path)) === parentPathKey
    )
    if (firstDirectFileIndex >= 0) return firstDirectFileIndex
  }

  let lastDescendantIndex = -1
  for (const [index, entry] of entries.entries()) {
    if (isWorkspacePathDescendant(entry.path, parentPath)) {
      lastDescendantIndex = index
    }
  }
  if (lastDescendantIndex >= 0) return lastDescendantIndex + 1

  const parentIndex = entries.findIndex((entry) =>
    entry.kind === 'folder' && createWorkspacePathKey(entry.path) === parentPathKey
  )
  return parentIndex >= 0 ? parentIndex + 1 : 0
}

export function isSafeWorkspaceEntryName(name: string): boolean {
  return Boolean(
    name &&
    name === name.trim() &&
    name !== '.' &&
    name !== '..' &&
    !name.includes('/') &&
    !name.includes('\\') &&
    !/[\r\n]/u.test(name)
  )
}

export function createWorkspaceInternalDragData(
  payload: WorkspaceInternalDragPayload
): string {
  return JSON.stringify(payload)
}

export function parseWorkspaceInternalDragData(
  value: string
): WorkspaceInternalDragPayload | null {
  try {
    const parsed = JSON.parse(value) as Partial<WorkspaceInternalDragPayload>
    return typeof parsed.rootPath === 'string' &&
      typeof parsed.path === 'string' &&
      typeof parsed.relativePath === 'string' &&
      isCanonicalVirtualWorkspaceRelativePath(parsed.relativePath) &&
      typeof parsed.name === 'string' &&
      (parsed.kind === 'file' || parsed.kind === 'folder')
      ? {
          rootPath: parsed.rootPath,
          path: parsed.path,
          relativePath: parsed.relativePath,
          name: parsed.name,
          kind: parsed.kind
        }
      : null
  } catch {
    return null
  }
}

export function canMoveWorkspaceEntryToParent({
  sourcePath,
  targetParentPath
}: {
  sourcePath: string
  targetParentPath: string
}): boolean {
  return (
    createWorkspacePathKey(sourcePath) !== createWorkspacePathKey(targetParentPath) &&
    createWorkspacePathKey(createWorkspacePathParent(sourcePath)) !==
      createWorkspacePathKey(targetParentPath) &&
    !isWorkspacePathDescendant(targetParentPath, sourcePath)
  )
}
