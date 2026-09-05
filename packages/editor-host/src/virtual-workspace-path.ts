export const ephemeralWorkspaceRootPath = '/untitled'
export const persistedDraftWorkspaceRootPrefix = '/drafts/'

/** A readable creation date is metadata; independent drafts require unique identities. */
export function createDraftWorkspaceId(timestamp = Date.now()): string {
  const date = new Date(timestamp)
  const pad = (value: number) => String(value).padStart(2, '0')
  const day = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
  const time = `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  return `${day}-${time}-${crypto.randomUUID()}`
}

export function createPersistedDraftWorkspaceRootPath(draftId: string): string {
  if (!isCanonicalVirtualWorkspaceSegment(draftId)) {
    throw new Error(`Invalid persisted Draft id: ${draftId}`)
  }
  return `${persistedDraftWorkspaceRootPrefix}${draftId}`
}

export function isPersistedDraftWorkspaceRootPath(rootPath: string): boolean {
  if (!rootPath.startsWith(persistedDraftWorkspaceRootPrefix)) {
    return false
  }
  const draftId = rootPath.slice(persistedDraftWorkspaceRootPrefix.length)
  return isCanonicalVirtualWorkspaceSegment(draftId)
}

export function isVirtualWorkspaceRootPath(rootPath: string): boolean {
  return (
    rootPath === ephemeralWorkspaceRootPath ||
    isPersistedDraftWorkspaceRootPath(rootPath)
  )
}

export function readPersistedDraftWorkspaceId(rootPath: string): string | null {
  return isPersistedDraftWorkspaceRootPath(rootPath)
    ? rootPath.slice(persistedDraftWorkspaceRootPrefix.length)
    : null
}

export function createVirtualWorkspaceRelativePath({
  rootPath,
  path
}: {
  rootPath: string
  path: string
}): string | null {
  if (!isVirtualWorkspaceRootPath(rootPath)) {
    return null
  }
  if (path === rootPath) {
    return ''
  }
  const prefix = `${rootPath}/`
  if (!path.startsWith(prefix)) {
    return null
  }
  const relativePath = path.slice(prefix.length)
  return isCanonicalVirtualWorkspaceRelativePath(relativePath) ? relativePath : null
}

export function createVirtualWorkspacePath({
  rootPath,
  relativePath
}: {
  rootPath: string
  relativePath: string
}): string {
  if (
    !isVirtualWorkspaceRootPath(rootPath) ||
    (relativePath !== '' && !isCanonicalVirtualWorkspaceRelativePath(relativePath))
  ) {
    throw new Error(`Invalid virtual workspace path: ${rootPath}/${relativePath}`)
  }
  return relativePath ? `${rootPath}/${relativePath}` : rootPath
}

export function isCanonicalVirtualWorkspaceRelativePath(path: string): boolean {
  return (
    path.length > 0 &&
    !path.startsWith('/') &&
    !path.endsWith('/') &&
    !path.includes('\\') &&
    path.split('/').every(isCanonicalVirtualWorkspaceSegment)
  )
}

function isCanonicalVirtualWorkspaceSegment(segment: string): boolean {
  return (
    segment.length > 0 &&
    segment !== '.' &&
    segment !== '..' &&
    !segment.includes('/') &&
    !segment.includes('\\')
  )
}
