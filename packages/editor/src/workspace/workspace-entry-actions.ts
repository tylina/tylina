import type {
  WorkspaceCreateEntryRequest, WorkspaceDeleteEntryRequest, WorkspaceImportEntriesRequest,
  WorkspaceImportFilesRequest, WorkspaceMoveEntryRequest, WorkspaceRenameEntryRequest,
  WorkspacePersistenceApi, PersistedWorkspaceRecord, WorkspaceRenameEntryResult
} from '@tylina/editor-host/workspace-persistence'
import type { WorkspaceWriteQueue } from './workspace-write-queue'

export function createWorkspaceEntryActions({ api, prepare, preparePath, queue, applyRecord, applyRename }: {
  api: WorkspacePersistenceApi | undefined
  prepare(): Promise<boolean>
  preparePath?(request: { rootPath: string; path: string }): Promise<void>
  queue: WorkspaceWriteQueue
  applyRecord(record: PersistedWorkspaceRecord | null, deletedPath?: string): void
  applyRename(result: WorkspaceRenameEntryResult | null): void
}) {
  const run = (action: () => Promise<void>): Promise<boolean> => {
    if (!api) return Promise.resolve(false)
    return prepare().then((ready) => ready ? queue.run(async () => { await action(); return true }) : false)
      .catch((error) => { console.error('Workspace file operation failed', error); return false })
  }
  return {
    handleCreateWorkspaceEntry: (request: WorkspaceCreateEntryRequest) =>
      run(async () => applyRecord(await api!.createWorkspaceEntry(request))),
    handleRenameWorkspaceEntry: (request: WorkspaceRenameEntryRequest) =>
      run(async () => { await preparePath?.(request); applyRename(await api!.renameWorkspaceEntry(request)) }),
    handleMoveWorkspaceEntry: (request: WorkspaceMoveEntryRequest) =>
      run(async () => { await preparePath?.(request); applyRename(await api!.moveWorkspaceEntry(request)) }),
    handleImportWorkspaceEntries: (request: WorkspaceImportEntriesRequest) =>
      run(async () => applyRecord(await api!.importWorkspaceEntries(request))),
    handleImportWorkspaceFiles: (request: WorkspaceImportFilesRequest) =>
      api?.importWorkspaceFiles ? run(async () => {
        const record = await api.importWorkspaceFiles!(request)
        if (!record) throw new Error('The selected files were not imported')
        applyRecord(record)
      }) : Promise.resolve(false),
    handleDeleteWorkspaceEntry: (request: WorkspaceDeleteEntryRequest) =>
      run(async () => { await preparePath?.(request); applyRecord(await api!.deleteWorkspaceEntry(request), request.path) }),
    handleCopyWorkspaceText: (text: string) => {
      void api?.copyWorkspaceText(text).catch((error) => console.error('Copy workspace text failed', error))
    }
  }
}
