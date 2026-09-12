import type {
  PersistedRecentEntry,
  PersistedWorkspaceOpenResult,
  PersistedWorkspaceRecord,
  WorkspaceCreateEntryRequest,
  WorkspaceDeleteEntryRequest,
  WorkspaceImportEntriesRequest,
  WorkspaceImportFilesRequest,
  WorkspaceMoveEntryRequest,
  WorkspacePathActionRequest,
  WorkspaceRenameEntryRequest
} from '@tylina/editor-host/workspace-persistence'
import type { WorkspaceSidebarRecentEntry } from './ui-model'
import type { WorkspaceSaveIssue } from './use-workspace-durability'

export interface WorkspaceSessionController {
  getMainlessHistoryTarget(): string | null
  agentFileOwner?: import('@tylina/agent-tools/canonical-files').CanonicalFileOwner
  workspaceRecentEntries: PersistedRecentEntry[]
  browsingWorkspaceRecord: PersistedWorkspaceRecord | null
  activeRecentEntryKind: PersistedRecentEntry['kind']
  workspaceFolderPaths: string[]
  hasLoadedWorkspaceSession: boolean
  hasUnsavedChanges: boolean
  workspaceSaveIssue: WorkspaceSaveIssue | null
  workspaceEntryIssue: string | null
  dismissWorkspaceEntryIssue(): void
  applyPersistedWorkspaceOpenResult(result: PersistedWorkspaceOpenResult): void
  handleOpenPreparedWorkspace(result: PersistedWorkspaceOpenResult): void
  prepareApplicationClose(): Promise<boolean>
  prepareWorkspaceSave(): Promise<boolean>
  prepareGitBranchSwitch(rootPath: string): Promise<boolean>
  handleOpenTypstPath(path: string): void
  handleRequestOpenItem(kind?: 'file' | 'workspace'): Promise<'file' | 'workspace' | null>
  handleSaveWorkspace(): Promise<boolean>
  handleSaveWorkspaceAs(): Promise<boolean>
  handleUseExternalConflictVersion(): boolean
  handleKeepCurrentConflictVersion(): Promise<boolean>
  handleCreateDraftWorkspace(): void
  handleOpenRecentEntry(entry: PersistedRecentEntry): void
  handleDeleteRecentEntry(entry: WorkspaceSidebarRecentEntry, options?: { deleteContents: boolean }): Promise<void>
  handleRenameRecentEntry(entry: WorkspaceSidebarRecentEntry, name: string): void
  handleSwitchWorkspaceMainFile(filePath: string, signal?: AbortSignal): Promise<boolean>
  handleToggleWorkspaceMainFile(filePath: string): void
  handleOpenWorkspaceSourceFile(filePath: string): void
  handleToggleDocumentFileInvisible(filePath: string): void
  handleToggleDocumentFileFocus(filePath: string): void
  handleCreateWorkspaceEntry(request: WorkspaceCreateEntryRequest): void
  handleRenameWorkspaceEntry(request: WorkspaceRenameEntryRequest): void
  handleMoveWorkspaceEntry(request: WorkspaceMoveEntryRequest): void
  handleImportWorkspaceEntries(request: WorkspaceImportEntriesRequest): void
  handleImportWorkspaceFiles(request: WorkspaceImportFilesRequest): Promise<boolean>
  handleDeleteWorkspaceEntry(request: WorkspaceDeleteEntryRequest): void
  handleRevealWorkspacePath(request: WorkspacePathActionRequest): void
  handleShowWorkspacePathInfo(request: WorkspacePathActionRequest): void
  handleOpenWorkspacePath(request: WorkspacePathActionRequest): void
  handleCopyWorkspacePath(request: WorkspacePathActionRequest): void
  handleCopyWorkspaceText(text: string): void
}
