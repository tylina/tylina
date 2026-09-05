import type {
  WorkspaceCreateEntryRequest, WorkspaceDeleteEntryRequest, WorkspaceImportEntriesRequest,
  WorkspaceImportFilesRequest, WorkspaceMoveEntryRequest, WorkspaceRenameEntryRequest,
  WorkspacePersistenceApi, PersistedWorkspaceRecord, WorkspaceRenameEntryResult
} from '@tylina/editor-host/workspace-persistence'
import type { WorkspaceWriteQueue } from './workspace-write-queue'

export function createWorkspaceEntryActions({ api, prepare, queue, applyRecord, applyRename }: {
  api: WorkspacePersistenceApi | undefined
  prepare(): Promise<boolean>
  queue: WorkspaceWriteQueue
  applyRecord(record: PersistedWorkspaceRecord | null, deletedPath?: string): void
  applyRename(result: WorkspaceRenameEntryResult | null): void
}) {
  const run = (action: () => Promise<void>) => {
    if (!api) return
    void prepare().then((ready) => ready ? queue.run(action) : undefined)
      .catch((error) => console.error('Workspace file operation failed', error))
  }
  return {
    handleCreateWorkspaceEntry: (request: WorkspaceCreateEntryRequest) =>
      run(async () => applyRecord(await api!.createWorkspaceEntry(request))),
    handleRenameWorkspaceEntry: (request: WorkspaceRenameEntryRequest) =>
      run(async () => applyRename(await api!.renameWorkspaceEntry(request))),
    handleMoveWorkspaceEntry: (request: WorkspaceMoveEntryRequest) =>
      run(async () => applyRename(await api!.moveWorkspaceEntry(request))),
    handleImportWorkspaceEntries: (request: WorkspaceImportEntriesRequest) =>
      run(async () => applyRecord(await api!.importWorkspaceEntries(request))),
    handleImportWorkspaceFiles: (request: WorkspaceImportFilesRequest) =>
      run(async () => { if (api?.importWorkspaceFiles) applyRecord(await api.importWorkspaceFiles(request)) }),
    handleDeleteWorkspaceEntry: (request: WorkspaceDeleteEntryRequest) =>
      run(async () => applyRecord(await api!.deleteWorkspaceEntry(request), request.path)),
    handleCopyWorkspaceText: (text: string) => {
      void api?.copyWorkspaceText(text).catch((error) => console.error('Copy workspace text failed', error))
    }
  }
}
