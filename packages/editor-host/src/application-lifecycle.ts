import type { PersistedWorkspaceRecord, PersistedWorkspaceOpenResult } from './workspace-persistence'
import type { WorkspaceOpenRequest } from './workspace-navigation'

export const APPLICATION_LIFECYCLE_CHANNELS = {
  beforeClose: 'tylina:application-lifecycle:before-close',
  completeClose: 'tylina:application-lifecycle:complete-close',
  openTypstPath: 'tylina:application-lifecycle:open-typst-path',
  readyForOpenTypstPaths: 'tylina:application-lifecycle:ready-for-open-typst-paths'
} as const

export type WorkspaceOpenLoader = () => Promise<PersistedWorkspaceOpenResult | null>

export interface ApplicationLifecycleApi {
  onReadWorkspace?(handler: () => PersistedWorkspaceRecord | null): () => void
  onCanChangeWorkspace?(handler: () => boolean): () => void
  onOpenWorkspace?(handler: (request: WorkspaceOpenRequest, load?: WorkspaceOpenLoader) => Promise<boolean>): () => void
  onCancelWorkspaceOpen?(handler: () => void): () => void
  onSave?(handler: () => Promise<boolean>): () => void
  onBeforeClose(handler: () => Promise<boolean>): () => void
  onOpenTypstPath(handler: (path: string) => void): () => void
  readyForOpenTypstPaths(): void
  updateWorkspaceState?(workspace: PersistedWorkspaceRecord): void
}
