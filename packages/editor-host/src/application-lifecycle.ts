import type { PersistedWorkspaceRecord, PersistedWorkspaceOpenResult } from './workspace-persistence'
import type { WorkspaceOpenRequest } from './workspace-navigation'

export const APPLICATION_LIFECYCLE_CHANNELS = {
  beforeClose: 'tylina:application-lifecycle:before-close',
  completeClose: 'tylina:application-lifecycle:complete-close',
  openTypstPath: 'tylina:application-lifecycle:open-typst-path',
  readyForOpenTypstPaths: 'tylina:application-lifecycle:ready-for-open-typst-paths'
} as const

export type WorkspaceOpenLoader = () => Promise<PersistedWorkspaceOpenResult | null>

export interface CanonicalWorkspaceSnapshot {
  workspace: PersistedWorkspaceRecord
  /** Editor-owned source/resource revision; navigation and rendering do not advance it. */
  sourceRevision: number
}

/** A loader may discover workspace identity (for example after choosing a clone destination). */
export type WorkspaceOpenHandler = (...args:
  | [request: WorkspaceOpenRequest, load?: WorkspaceOpenLoader]
  | [request: Pick<WorkspaceOpenRequest, 'main' | 'file'>, load: WorkspaceOpenLoader]
) => Promise<boolean>

export interface ApplicationLifecycleApi {
  onReadWorkspace?(handler: () => CanonicalWorkspaceSnapshot | null): () => void
  onCanChangeWorkspace?(handler: () => boolean): () => void
  onOpenWorkspace?(handler: WorkspaceOpenHandler): () => void
  onCancelWorkspaceOpen?(handler: () => void): () => void
  onSave?(handler: () => Promise<boolean>): () => void
  onBeforeClose(handler: () => Promise<boolean>): () => void
  onOpenTypstPath(handler: (path: string) => void): () => void
  readyForOpenTypstPaths(): void
  updateWorkspaceState?(workspace: PersistedWorkspaceRecord, sourceRevision: number): void
}
