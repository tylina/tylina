import { realpath } from 'node:fs/promises'
import { createNodeWorkspaceFileSystem, importNodeWorkspaceEntries } from '@tylina/node-runtime/workspace'
import type { PersistedWorkspaceRecord, WorkspaceImportEntriesRequest } from '@tylina/editor-host/workspace-persistence'
import { createWorkspacePathChild, createWorkspacePathRelative } from '@tylina/editor-host/workspace-path'
import { isUntitledDraftRootPath, readPersistedDraftWorkspace } from './drafts'
import { requireWorkspacePathActionTarget } from './path-actions'
import { createWorkspaceRecordFromFolder } from './workspace-record'
import { parsePersistedDraftMetadata } from './normalization'

export async function importWorkspaceEntries({ request, draftsDirPath, onDraftSaved }: {
  request: WorkspaceImportEntriesRequest
  draftsDirPath: string
  onDraftSaved(workspace: PersistedWorkspaceRecord): void
}): Promise<PersistedWorkspaceRecord | null> {
  const physicalRoot = requireWorkspacePathActionTarget({ draftsDirPath,
    request: { rootPath: request.rootPath, path: request.rootPath } })
  const parent = createWorkspacePathRelative({ rootPath: request.rootPath, path: request.targetParentPath })
  if (parent === null) throw new Error('The import destination is outside its workspace')
  const draft = isUntitledDraftRootPath(request.rootPath)
  if (draft) {
    const fs = createNodeWorkspaceFileSystem(await realpath(physicalRoot))
    const info = await fs.stat('metadata.json')
    if (!info || (info.size ?? 0) > 1024 * 1024) throw new Error('Draft metadata is unavailable or too large')
    const metadata = await fs.readFile('metadata.json')
    if (!metadata) return null
    const current = parsePersistedDraftMetadata(new TextDecoder().decode(metadata.bytes))
    if (current.rootPath !== request.rootPath || current.mainFilePath !== request.currentMainFilePath) return null
  }
  const imported = await importNodeWorkspaceEntries(physicalRoot, request.sourcePaths, parent)
  const workspace = draft ? await readPersistedDraftWorkspace(physicalRoot)
    : await createWorkspaceRecordFromFolder(request.rootPath, request.currentMainFilePath,
      imported.files.map(relativePath => createWorkspacePathChild({ rootPath: request.rootPath, relativePath })))
  if (!workspace) throw new Error('The imported workspace could not be read back')
  if (draft) onDraftSaved(workspace)
  return workspace
}
