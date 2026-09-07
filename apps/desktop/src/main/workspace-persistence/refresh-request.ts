import type { WorkspaceFolderRefreshRequest } from '@tylina/editor-host/workspace-persistence'

export function normalizeWorkspaceFolderRefreshRequest(value: unknown): WorkspaceFolderRefreshRequest {
  const request = value as Partial<WorkspaceFolderRefreshRequest>
  const paths = (value: unknown) => Array.isArray(value) ? value.filter((path): path is string => typeof path === 'string') : []
  return {
    rootPath: typeof request?.rootPath === 'string' ? request.rootPath : '',
    currentMainFilePath:
      typeof request?.currentMainFilePath === 'string' ? request.currentMainFilePath : null,
    scope: request?.scope === 'file' ? 'file' : 'workspace',
    loadedFilePaths: paths(request?.loadedFilePaths),
    filePaths: paths(request?.filePaths),
    resourcePaths: paths(request?.resourcePaths)
  }
}
