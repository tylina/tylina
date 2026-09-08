import type {
  WorkspaceCreateEntryRequest, WorkspaceDeleteEntryRequest, WorkspaceImportEntriesRequest,
  WorkspaceImportFilesRequest, WorkspaceMoveEntryRequest, WorkspaceRenameEntryRequest,
  WorkspacePersistenceApi, PersistedWorkspaceRecord, WorkspaceRenameEntryResult
} from '@tylina/editor-host/workspace-persistence'
import type { WorkspaceWriteQueue } from './workspace-write-queue'

export function createWorkspaceEntryActions({ api, prepare, preparePath, queue, applyRecord, applyRename, onIssue }: {
  api: WorkspacePersistenceApi | undefined
  prepare(): Promise<boolean>
  preparePath?(request: { rootPath: string; path: string }): Promise<void>
  onIssue?(rootPath: string, detail: string | null): void
  queue: WorkspaceWriteQueue
  applyRecord(record: PersistedWorkspaceRecord | null, deletedPath?: string): void
  applyRename(result: WorkspaceRenameEntryResult | null): void
}) {
  const receipt = <T,>(value: T | null): T => {
    if (value === null) throw new Error()
    return value
  }
  const run = (rootPath: string, action: () => Promise<void>): Promise<boolean> => {
    if (!api) return Promise.resolve(false)
    return prepare().then((ready) => ready ? queue.run(async () => {
      onIssue?.(rootPath, null)
      await action()
      return true
    }) : false).catch((error) => {
      onIssue?.(rootPath, error instanceof Error ? error.message : String(error))
      return false
    })
  }
  return {
    handleCreateWorkspaceEntry: (request: WorkspaceCreateEntryRequest) =>
      run(request.rootPath, async () => applyRecord(receipt(await api!.createWorkspaceEntry(request)))),
    handleRenameWorkspaceEntry: (request: WorkspaceRenameEntryRequest) =>
      run(request.rootPath, async () => { await preparePath?.(request); applyRename(receipt(await api!.renameWorkspaceEntry(request))) }),
    handleMoveWorkspaceEntry: (request: WorkspaceMoveEntryRequest) =>
      run(request.rootPath, async () => { await preparePath?.(request); applyRename(receipt(await api!.moveWorkspaceEntry(request))) }),
    handleImportWorkspaceEntries: (request: WorkspaceImportEntriesRequest) =>
      run(request.rootPath, async () => applyRecord(receipt(await api!.importWorkspaceEntries(request)))),
    handleImportWorkspaceFiles: (request: WorkspaceImportFilesRequest) =>
      api?.importWorkspaceFiles ? run(request.rootPath, async () => {
        const record = await api.importWorkspaceFiles!(request)
        if (!record) throw new Error('The selected files were not imported')
        applyRecord(record)
      }) : Promise.resolve(false),
    handleDeleteWorkspaceEntry: (request: WorkspaceDeleteEntryRequest) =>
      run(request.rootPath, async () => { await preparePath?.(request); applyRecord(receipt(await api!.deleteWorkspaceEntry(request)), request.path) }),
    handleCopyWorkspaceText: (text: string) => {
      void api?.copyWorkspaceText(text).catch((error) => console.error('Copy workspace text failed', error))
    }
  }
}
