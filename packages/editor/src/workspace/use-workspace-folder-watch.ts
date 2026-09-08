import { useEffect } from 'react'
import type { PersistedRecentEntryKind, PersistedWorkspaceRecord, WorkspacePersistenceApi } from '@tylina/editor-host/workspace-persistence'
import { isPersistedDraftWorkspaceRootPath } from '@tylina/editor-host/virtual-workspace-path'

export function useWorkspaceFolderWatch({ api, loaded, workspace, kind }: {
  api?: WorkspacePersistenceApi | null
  loaded: boolean
  workspace: PersistedWorkspaceRecord
  kind?: PersistedRecentEntryKind
}): void {
  const root = workspace.rootPath
  // File bodies never cross this boundary. Unopened resources and directory listings are not subscriptions.
  const filePathsKey = JSON.stringify([...new Set([
    ...Object.keys(workspace.files),
    ...Object.values(workspace.resources).filter(resource => resource.contentsBase64 !== undefined).map(resource => resource.path)
  ])].sort())
  useEffect(() => {
    if (!api || !loaded) return
    const watch = kind === 'workspace' || kind === 'file' ||
      (kind === 'untitled' && isPersistedDraftWorkspaceRootPath(root))
    void api.setWorkspaceFolderWatch(watch ? root : null, watch ? JSON.parse(filePathsKey) as string[] : [])
      .catch(error => console.error('Workspace folder watch failed', error))
    return () => { void api.setWorkspaceFolderWatch(null) }
  }, [api, loaded, root, kind, filePathsKey])
}
