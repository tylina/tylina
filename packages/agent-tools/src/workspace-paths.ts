import { createWorkspacePathChild, createWorkspacePathRelative } from '@tylina/editor-host/workspace-path'
import { isCanonicalVirtualWorkspaceRelativePath } from '@tylina/editor-host/virtual-workspace-path'

export function resolveTylinaMcpSourceFilePath({ rootPath, mainFilePath, file }: {
  rootPath: string; mainFilePath: string | null; file?: string
}): string {
  if (!mainFilePath) throw new Error('This workspace does not have a main Typst file.')
  return file === undefined ? mainFilePath : resolveTylinaMcpWorkspaceRelativePath(rootPath, file)
}

export function resolveTylinaMcpWorkspaceRelativePath(rootPath: string, path: string): string {
  if (path.length > 4096 || !isCanonicalVirtualWorkspaceRelativePath(path)) {
    throw new Error('Tylina MCP path must be a canonical workspace-relative path')
  }
  return createWorkspacePathChild({ rootPath, relativePath: path })
}

export function createTylinaMcpDisplayRelativePath(rootPath: string, path: string): string {
  const relative = createWorkspacePathRelative({ rootPath, path })
  if (relative === null || !isCanonicalVirtualWorkspaceRelativePath(relative)) {
    throw new Error('Tylina MCP provider path is outside the workspace')
  }
  return relative
}
