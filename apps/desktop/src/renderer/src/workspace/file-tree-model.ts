export const TYLINA_WORKSPACE_ENTRY_DRAG_TYPE = 'application/x-tylina-workspace-entry'

export type WorkspaceTreeEditRequest =
  | { kind: 'create-file'; parentPath: string; depth: number }
  | { kind: 'create-folder'; parentPath: string; depth: number }
  | { kind: 'rename'; path: string; parentPath: string; depth: number; initialName: string }

export interface WorkspaceInternalDragPayload {
  rootPath: string
  path: string
  name: string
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

  const editingPath = request.kind === 'rename' ? normalizeWorkspacePath(request.path) : null
  const parentPath = normalizeWorkspacePath(request.parentPath)
  const hasSiblingCollision = entries.some((entry) =>
    normalizeWorkspacePath(entry.path) !== editingPath &&
    normalizeWorkspacePath(createWorkspacePathParent(entry.path)) === parentPath &&
    entry.name === name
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

  const parentPath = normalizeWorkspacePath(request.parentPath)
  if (request.kind === 'create-folder') {
    const firstDirectFileIndex = entries.findIndex((entry) =>
      entry.kind === 'file' &&
      normalizeWorkspacePath(createWorkspacePathParent(entry.path)) === parentPath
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
    entry.kind === 'folder' && normalizeWorkspacePath(entry.path) === parentPath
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
      typeof parsed.name === 'string'
      ? { rootPath: parsed.rootPath, path: parsed.path, name: parsed.name }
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
  const source = normalizeWorkspacePath(sourcePath)
  const targetParent = normalizeWorkspacePath(targetParentPath)
  return (
    source !== targetParent &&
    createWorkspacePathParent(source) !== targetParent &&
    !targetParent.startsWith(`${source}/`)
  )
}

export function createWorkspacePathParent(path: string): string {
  const normalized = normalizeWorkspacePath(path).replace(/\/+$/u, '')
  const separatorIndex = normalized.lastIndexOf('/')
  if (separatorIndex < 0) return ''
  if (separatorIndex === 0) return '/'
  return normalized.slice(0, separatorIndex)
}

export function createWorkspacePathBasename(path: string): string {
  const normalized = normalizeWorkspacePath(path).replace(/\/+$/u, '')
  return normalized.slice(normalized.lastIndexOf('/') + 1)
}

function isWorkspacePathDescendant(path: string, parentPath: string): boolean {
  const parent = normalizeWorkspacePath(parentPath).replace(/\/+$/u, '') || '/'
  const candidate = normalizeWorkspacePath(path)
  return candidate !== parent && candidate.startsWith(parent === '/' ? '/' : `${parent}/`)
}

function normalizeWorkspacePath(path: string): string {
  return path.replace(/\\/gu, '/')
}
