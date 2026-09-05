import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { isVirtualWorkspaceRootPath } from '@tylina/editor-host/virtual-workspace-path'
import type { WorkspaceHistoryService } from './service'

export async function readWorkspaceHistoryRecovery({
  service,
  rootPath,
  mainFilePath
}: {
  service: Pick<WorkspaceHistoryService, 'list' | 'read'>
  rootPath: string
  mainFilePath: string
}): Promise<PersistedWorkspaceRecord | null> {
  const latest = (await service.list(rootPath))[0]
  if (!latest) return null
  const version = await service.read(rootPath, latest.id)
  if (!version || version.files[mainFilePath] === undefined) return null

  const files = Object.fromEntries(
    Object.entries(version.files).map(([path, contents]) => [
      path,
      { path, contents }
    ])
  )
  return {
    rootPath,
    mainFilePath,
    ...(!isVirtualWorkspaceRootPath(rootPath)
      ? { rootAccess: 'filesystem' as const }
      : {}),
    activeSourceFilePath: mainFilePath,
    filePaths: Object.keys(files),
    files,
    resources: {}
  }
}
