import { URI, Utils } from 'vscode-uri'

import {
  createVirtualWorkspacePath,
  createVirtualWorkspaceRelativePath,
  isCanonicalVirtualWorkspaceRelativePath,
  isVirtualWorkspaceRootPath
} from '@tylina/editor-host/virtual-workspace-path'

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

export function createWorkspaceFileUri(path: string): string {
  return createCanonicalFileUri(path).toString()
}

export function createWorkspacePathBasename(path: string): string {
  return Utils.basename(createCanonicalFileUri(path))
}

export function createWorkspacePathExtension(path: string): string {
  return Utils.extname(createCanonicalFileUri(path))
}

export function createWorkspacePathParent(path: string): string {
  if (!isAbsoluteWorkspacePath(path) && !path.includes('/') && !path.includes('\\')) {
    return ''
  }
  return restoreWorkspacePathStyle(path, Utils.dirname(createCanonicalFileUri(path)))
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

  const child = Utils.joinPath(createCanonicalFileUri(rootPath), ...relativePath.split('/'))
  return restoreWorkspacePathStyle(rootPath, child)
}

export function resolveWorkspacePathReference({
  rootPath,
  reference
}: {
  rootPath: string
  reference: string
}): string | null {
  let candidate: URI
  try {
    if (isAbsoluteWorkspacePath(reference)) {
      candidate = createCanonicalFileUri(decodeURI(reference))
    } else {
      let absoluteReference: URL | null = null
      try {
        absoluteReference = new URL(reference)
      } catch {
        // Relative references are resolved against the workspace root below.
      }
      if (absoluteReference) {
        if (absoluteReference.protocol !== 'file:') return null
        candidate = URI.parse(absoluteReference.href)
      } else {
        const root = createCanonicalFileUri(rootPath)
        const directory = root.path.endsWith('/')
          ? root
          : root.with({ path: `${root.path}/` })
        candidate = URI.parse(new URL(reference, directory.toString()).href)
      }
    }
  } catch {
    return null
  }

  const path = restoreWorkspacePathStyle(rootPath, candidate)
  return createWorkspacePathRelative({ rootPath, path }) === null ? null : path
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
  if (isWindowsDrivePath(path)) {
    return URI.from({
      scheme: 'file',
      path: `/${createPortableWindowsPath(path)}`
    })
  }
  if (isWindowsUncPath(path)) {
    const portablePath = createPortableWindowsPath(path)
    const authorityAndPath = portablePath.slice(2)
    const authorityEnd = authorityAndPath.indexOf('/')
    return URI.from({
      scheme: 'file',
      authority: authorityEnd < 0
        ? authorityAndPath
        : authorityAndPath.slice(0, authorityEnd),
      path: authorityEnd < 0 ? '/' : authorityAndPath.slice(authorityEnd)
    })
  }
  return URI.parse(URI.file(path).toString())
}

function createUriPathSegments(uri: URI): string[] {
  return uri.path.split('/').filter(Boolean)
}

export function isAbsoluteWorkspacePath(path: string): boolean {
  return (
    path.startsWith('/') ||
    path.startsWith('\\') ||
    (path.length >= 2 && path[1] === ':')
  )
}

function isWindowsWorkspacePath(path: string, resource: URI): boolean {
  return (
    resource.authority.length > 0 ||
    isWindowsDrivePath(path)
  )
}

function isWindowsDrivePath(path: string): boolean {
  return (
    path.length >= 3 &&
    path[1] === ':' &&
    isWindowsPathSeparator(path[2] ?? '')
  )
}

function isWindowsUncPath(path: string): boolean {
  return (
    path.length >= 2 &&
    isWindowsPathSeparator(path[0] ?? '') &&
    path[1] === path[0]
  )
}

function isWindowsPathSeparator(character: string): boolean {
  return character === '/' || character === '\\'
}

function createPortableWindowsPath(path: string): string {
  return path.split('\\').join('/')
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
