import type { PersistedRecentEntry, PersistedWorkspaceOpenResult } from './workspace-persistence'
import { createWorkspacePathChild } from './workspace-path'

/** Host-owned identity plus canonical relative paths; no source travels in a navigation request. */
export interface WorkspaceOpenRequest {
  entry: PersistedRecentEntry
  main?: string | null
  file?: string | null
}

export function selectWorkspaceLocation(
  result: PersistedWorkspaceOpenResult,
  location: Pick<WorkspaceOpenRequest, 'main' | 'file'>
): PersistedWorkspaceOpenResult {
  const workspace = { ...result.workspace }
  const resolve = (relative: string | null) => {
    if (relative === null) return null
    const path = createWorkspacePathChild({ rootPath: workspace.rootPath, relativePath: relative })
    if (!workspace.files[path]) throw new Error(`The workspace has no editable file: ${relative}`)
    return path
  }
  if (location.main !== undefined) {
    workspace.mainFilePath = resolve(location.main)
    workspace.activeSourceFilePath = workspace.mainFilePath
  }
  if (location.file !== undefined) workspace.activeSourceFilePath = resolve(location.file)
  return { workspace, recentEntry: { ...result.recentEntry, mainFilePath: workspace.mainFilePath } }
}
