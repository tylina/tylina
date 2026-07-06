import type { WorkspaceFile, WorkspaceResource } from '@tylina/document-intelligence'

export const WORKSPACE_PERSISTENCE_CHANNELS = {
  loadSession: 'tylina:workspace-persistence:load-session',
  saveSession: 'tylina:workspace-persistence:save-session'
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

export interface WorkspacePersistenceApi {
  loadSession(): Promise<PersistedWorkspaceSession | null>
  saveSession(session: PersistedWorkspaceSession): Promise<void>
}
