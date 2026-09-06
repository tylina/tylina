import { lstat, realpath } from 'node:fs/promises'
import { isAbsolute, join, relative, sep } from 'node:path'
import { isCanonicalVirtualWorkspaceRelativePath } from '@tylina/editor-host/virtual-workspace-path'

export const excludedWorkspaceDirectories = new Set(['.git', '.hg', '.svn', 'node_modules', '.venv'])

export function requireWorkspaceRelativePath(path: string): string {
  if (typeof path !== 'string' || !isCanonicalVirtualWorkspaceRelativePath(path) || path.includes('\0') ||
    path.split('/').some((part) => excludedWorkspaceDirectories.has(part))) {
    throw new Error('Choose a canonical path inside the document project, outside repository and dependency metadata')
  }
  return path
}

export function nativeWorkspacePath(root: string, path: string): string {
  requireWorkspaceRelativePath(path)
  const candidate = join(root, ...path.split('/'))
  const inside = relative(root, candidate)
  if (!inside || inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside)) throw new Error('Path escapes the document project')
  return candidate
}

/** A selected project never follows repository-owned symlinks or special files. */
export async function checkWorkspacePath(root: string, path?: string): Promise<void> {
  if (await realpath(root) !== root || !(await lstat(root)).isDirectory()) throw new Error('The document project directory changed')
  if (!path) return
  const segments = requireWorkspaceRelativePath(path).split('/')
  let current = root
  for (const [index, segment] of segments.entries()) {
    current = join(current, segment)
    const info = await lstat(current).catch((error) => { if (isFileError(error, 'ENOENT')) return null; throw error })
    if (!info) return
    if (info.isSymbolicLink() || (!info.isFile() && !info.isDirectory()) ||
      (index < segments.length - 1 && !info.isDirectory())) throw new Error(`Unsupported project entry: ${path}`)
  }
}

export function isFileError(error: unknown, code: string): boolean {
  return error instanceof Error && 'code' in error && error.code === code
}
