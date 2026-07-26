import { URI, Utils } from 'vscode-uri'

import {
  createVirtualWorkspacePath,
  createVirtualWorkspaceRelativePath,
  isCanonicalVirtualWorkspaceRelativePath,
  isVirtualWorkspaceRootPath
} from './virtual-workspace-path'

export function createWorkspacePathKey(path: string): string {
  const resource = createCanonicalFileUri(path)
  if (!isWindowsWorkspacePath(path, resource)) {
    return resource.toString()
  }
  return resource.with({
    authority: resource.authority.toLowerCase(),
    path: resource.path.toLowerCase()
  }).toString()
}

export function createWorkspacePathBasename(path: string): string {
  return Utils.basename(URI.file(path))
}

export function createWorkspacePathParent(path: string): string {
  if (!isAbsoluteWorkspacePath(path) && !path.includes('/') && !path.includes('\\')) {
    return ''
  }
  return restoreWorkspacePathStyle(path, Utils.dirname(URI.file(path)))
}

export function createWorkspacePathRelative({
  rootPath,
  path
}: {
  rootPath: string
  path: string
}): string | null {
  if (isVirtualWorkspaceRootPath(rootPath)) {
    return createVirtualWorkspaceRelativePath({ rootPath, path })
  }

  const root = createCanonicalFileUri(rootPath)
  const candidate = createCanonicalFileUri(path)
  const isWindowsPath = isWindowsWorkspacePath(rootPath, root)
  if (
    isWindowsPath !== isWindowsWorkspacePath(path, candidate) ||
    comparePathComponent(root.authority, candidate.authority, isWindowsPath) !== 0
  ) {
    return null
  }

  const rootSegments = createUriPathSegments(root)
  const candidateSegments = createUriPathSegments(candidate)
  if (
    candidateSegments.length < rootSegments.length ||
    rootSegments.some((segment, index) =>
      comparePathComponent(segment, candidateSegments[index] ?? '', isWindowsPath) !== 0
    )
  ) {
    return null
  }
  return candidateSegments.slice(rootSegments.length).join('/')
}

export function createWorkspacePathChild({
  rootPath,
  relativePath
}: {
  rootPath: string
  relativePath: string
}): string {
  if (!isCanonicalVirtualWorkspaceRelativePath(relativePath)) {
    throw new Error(`Invalid workspace relative path: ${relativePath}`)
  }
  if (isVirtualWorkspaceRootPath(rootPath)) {
    return createVirtualWorkspacePath({ rootPath, relativePath })
  }

  const child = Utils.joinPath(URI.file(rootPath), ...relativePath.split('/'))
  return restoreWorkspacePathStyle(rootPath, child)
}

export function isWorkspacePathAtOrInside(path: string, parentPath: string): boolean {
  return createWorkspacePathRelative({ rootPath: parentPath, path }) !== null
}

export function isWorkspacePathDescendant(path: string, parentPath: string): boolean {
  const relativePath = createWorkspacePathRelative({ rootPath: parentPath, path })
  return relativePath !== null && relativePath !== ''
}

export function compareWorkspacePaths(left: string, right: string): number {
  return createWorkspacePathKey(left).localeCompare(createWorkspacePathKey(right), 'en')
}

export function createWorkspacePathSegments(path: string): string[] {
  return createUriPathSegments(createCanonicalFileUri(path))
}

function createCanonicalFileUri(path: string): URI {
  return URI.parse(URI.file(path).toString())
}

function createUriPathSegments(uri: URI): string[] {
  return uri.path.split('/').filter(Boolean)
}

function isAbsoluteWorkspacePath(path: string): boolean {
  return (
    path.startsWith('/') ||
    path.startsWith('\\') ||
    (path.length >= 2 && path[1] === ':')
  )
}

function isWindowsWorkspacePath(path: string, resource: URI): boolean {
  return (
    resource.authority.length > 0 ||
    (
      path.length >= 3 &&
      path[1] === ':' &&
      (path[2] === '/' || path[2] === '\\')
    )
  )
}

function comparePathComponent(left: string, right: string, caseInsensitive: boolean): number {
  const normalizedLeft = caseInsensitive ? left.toLowerCase() : left
  const normalizedRight = caseInsensitive ? right.toLowerCase() : right
  return normalizedLeft === normalizedRight ? 0 : normalizedLeft < normalizedRight ? -1 : 1
}

function restoreWorkspacePathStyle(referencePath: string, resource: URI): string {
  const usesBackslashes = referencePath.includes('\\')
  const separator = usesBackslashes ? '\\' : '/'
  const path = resource.path.split('/').join(separator)
  if (resource.authority) {
    return `${separator}${separator}${resource.authority}${path}`
  }
  if (referencePath.startsWith('/')) {
    return resource.path
  }
  if (referencePath.length >= 2 && referencePath[1] === ':') {
    const pathWithoutDrive = path.slice(3)
    return pathWithoutDrive
      ? `${referencePath.slice(0, 2)}${pathWithoutDrive}`
      : `${referencePath.slice(0, 2)}${separator}`
  }
  return path.startsWith(separator) ? path.slice(1) : path
}
