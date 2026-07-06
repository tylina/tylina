import type { WorkspaceFile, WorkspaceResource } from '@tylina/document-intelligence'

export const WORKSPACE_PERSISTENCE_CHANNELS = {
  loadSession: 'tylina:workspace-persistence:load-session',
  saveSession: 'tylina:workspace-persistence:save-session',
  openTypstFile: 'tylina:workspace-persistence:open-typst-file',
  openWorkspaceFolder: 'tylina:workspace-persistence:open-workspace-folder',
  openRecentEntry: 'tylina:workspace-persistence:open-recent-entry',
  deleteRecentEntry: 'tylina:workspace-persistence:delete-recent-entry'
} as const

export type PersistedEditorMode = 'document' | 'split'
export type PersistedRecentEntryKind = 'untitled' | 'workspace' | 'file'

export interface PersistedWorkspaceRecord {
  rootPath: string
  mainFilePath: string
  activeSourceFilePath: string
  files: Record<string, WorkspaceFile>
  resources: Record<string, WorkspaceResource>
}

export interface PersistedRecentEntry {
  kind: PersistedRecentEntryKind
  rootPath: string
  mainFilePath: string
  label: string
  contentSummary?: string | null
  updatedAt: number
}

export interface PersistedWorkspaceSession {
  version: 1
  updatedAt: number
  sidebarCollapsed: boolean
  currentWorkspaceRootPath: string
  activeSourceFilePath: string
  mode: PersistedEditorMode
  workspaces: PersistedWorkspaceRecord[]
  recentEntries: PersistedRecentEntry[]
}

export interface PersistedWorkspaceOpenResult {
  workspace: PersistedWorkspaceRecord
  recentEntry: PersistedRecentEntry
}

export interface WorkspacePersistenceApi {
  loadSession(): Promise<PersistedWorkspaceSession | null>
  saveSession(session: PersistedWorkspaceSession): Promise<void>
  openTypstFile(): Promise<PersistedWorkspaceOpenResult | null>
  openWorkspaceFolder(): Promise<PersistedWorkspaceOpenResult | null>
  openRecentEntry(entry: PersistedRecentEntry): Promise<PersistedWorkspaceOpenResult | null>
  deleteRecentEntry(entry: PersistedRecentEntry): Promise<void>
}
