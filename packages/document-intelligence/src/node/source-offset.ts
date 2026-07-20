import type { WorkspaceState } from '../index'

export function sourceContentsForPath(
  workspace: WorkspaceState,
  filePath: string
): string {
  const canonicalPath = workspaceFilePathForPath(workspace, filePath)
  const file = workspace.files[canonicalPath]
  if (!file) {
    throw new Error(`Workspace file is missing: ${filePath}`)
  }

  return file.contents
}

export function workspaceFilePathForPath(
  workspace: WorkspaceState,
  filePath: string
): string {
  if (workspace.files[filePath]) return filePath

  const normalizedPath = normalizeWorkspacePathIdentity(filePath)
  if (workspace.files[normalizedPath]) return normalizedPath

  const windowsPath = normalizedPath.replace(/\//gu, '\\')
  if (workspace.files[windowsPath]) return windowsPath

  throw new Error(`Workspace file is missing: ${filePath}`)
}

export function utf16OffsetToUtf8Offset(source: string, utf16Offset: number): number {
  assertSourceOffset(source, utf16Offset)
  return Buffer.byteLength(source.slice(0, utf16Offset), 'utf8')
}

export function utf8OffsetToUtf16Offset(source: string, utf8Offset: number): number {
  if (!Number.isInteger(utf8Offset) || utf8Offset < 0) {
    throw new Error(`Invalid UTF-8 source offset: ${utf8Offset}`)
  }

  let currentUtf8Offset = 0
  let currentUtf16Offset = 0
  while (currentUtf16Offset < source.length) {
    if (currentUtf8Offset >= utf8Offset) {
      return currentUtf16Offset
    }

    const codePoint = source.codePointAt(currentUtf16Offset)
    if (codePoint === undefined) {
      break
    }

    const charLength = codePoint > 0xffff ? 2 : 1
    const nextUtf16Offset = currentUtf16Offset + charLength
    const nextUtf8Offset =
      currentUtf8Offset +
      Buffer.byteLength(source.slice(currentUtf16Offset, nextUtf16Offset), 'utf8')

    if (nextUtf8Offset > utf8Offset) {
      return currentUtf16Offset
    }

    currentUtf8Offset = nextUtf8Offset
    currentUtf16Offset = nextUtf16Offset
  }

  if (currentUtf8Offset === utf8Offset) {
    return currentUtf16Offset
  }

  throw new Error(`UTF-8 source offset is outside the file: ${utf8Offset}`)
}

export function countLineBreaks(value: string): number {
  return value.split('\n').length - 1
}

function assertSourceOffset(source: string, offset: number): void {
  if (!Number.isInteger(offset) || offset < 0 || offset > source.length) {
    throw new Error(`Invalid source offset: ${offset}`)
  }
}

function normalizeWorkspacePathIdentity(path: string): string {
  return path.replace(/\\/gu, '/')
}
