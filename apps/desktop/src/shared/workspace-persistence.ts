import type { WorkspaceFile, WorkspaceResource } from '@tylina/document-intelligence'

export const WORKSPACE_PERSISTENCE_CHANNELS = {
  loadSession: 'tylina:workspace-persistence:load-session',
  saveSession: 'tylina:workspace-persistence:save-session',
  openWorkspaceItem: 'tylina:workspace-persistence:open-workspace-item',
  openTypstFile: 'tylina:workspace-persistence:open-typst-file',
  openWorkspaceFolder: 'tylina:workspace-persistence:open-workspace-folder',
  openRecentEntry: 'tylina:workspace-persistence:open-recent-entry',
  deleteRecentEntry: 'tylina:workspace-persistence:delete-recent-entry',
  createWorkspaceEntry: 'tylina:workspace-persistence:create-workspace-entry',
  renameWorkspaceEntry: 'tylina:workspace-persistence:rename-workspace-entry',
  deleteWorkspaceEntry: 'tylina:workspace-persistence:delete-workspace-entry',
  revealWorkspacePath: 'tylina:workspace-persistence:reveal-workspace-path'
} as const

export type PersistedEditorMode = 'document' | 'split'
export type PersistedRecentEntryKind = 'untitled' | 'workspace' | 'file'
export type WorkspaceEntryCreateKind = 'file' | 'folder'
export type WorkspaceItemSelection =
  | { kind: 'file'; path: string }
  | { kind: 'workspace'; path: string }

export interface PersistedWorkspaceRecord {
  rootPath: string
  mainFilePath: string | null
  activeSourceFilePath: string | null
  files: Record<string, WorkspaceFile>
  resources: Record<string, WorkspaceResource>
}

export interface PersistedRecentEntry {
  kind: PersistedRecentEntryKind
  rootPath: string
  mainFilePath: string | null
  label: string
  contentSummary?: string | null
  updatedAt: number
}

export interface PersistedWorkspaceSession {
  version: 1
  updatedAt: number
  sidebarCollapsed: boolean
  currentWorkspaceRootPath: string
  activeSourceFilePath: string | null
  mode: PersistedEditorMode
  workspaces: PersistedWorkspaceRecord[]
  recentEntries: PersistedRecentEntry[]
}

export interface PersistedWorkspaceOpenResult {
  workspace: PersistedWorkspaceRecord
  recentEntry: PersistedRecentEntry
}

export interface WorkspaceEntryMutationBase {
  rootPath: string
  currentMainFilePath: string | null
}

export interface WorkspaceCreateEntryRequest extends WorkspaceEntryMutationBase {
  parentPath: string
  name: string
  kind: WorkspaceEntryCreateKind
}

export interface WorkspaceRenameEntryRequest extends WorkspaceEntryMutationBase {
  path: string
  name: string
}

export interface WorkspaceDeleteEntryRequest extends WorkspaceEntryMutationBase {
  path: string
}

export interface WorkspacePersistenceApi {
  loadSession(): Promise<PersistedWorkspaceSession | null>
  saveSession(session: PersistedWorkspaceSession): Promise<void>
  openWorkspaceItem(): Promise<PersistedWorkspaceOpenResult | null>
  openTypstFile(): Promise<PersistedWorkspaceOpenResult | null>
  openWorkspaceFolder(): Promise<PersistedWorkspaceOpenResult | null>
  openRecentEntry(entry: PersistedRecentEntry): Promise<PersistedWorkspaceOpenResult | null>
  deleteRecentEntry(entry: PersistedRecentEntry): Promise<void>
  createWorkspaceEntry(
    request: WorkspaceCreateEntryRequest
  ): Promise<PersistedWorkspaceRecord | null>
  renameWorkspaceEntry(
    request: WorkspaceRenameEntryRequest
  ): Promise<PersistedWorkspaceRecord | null>
  deleteWorkspaceEntry(
    request: WorkspaceDeleteEntryRequest
  ): Promise<PersistedWorkspaceRecord | null>
  revealWorkspacePath(path: string): Promise<void>
}
