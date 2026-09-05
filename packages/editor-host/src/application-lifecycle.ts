import type { PersistedWorkspaceRecord } from './workspace-persistence'

export const APPLICATION_LIFECYCLE_CHANNELS = {
  beforeClose: 'tylina:application-lifecycle:before-close',
  completeClose: 'tylina:application-lifecycle:complete-close',
  openTypstPath: 'tylina:application-lifecycle:open-typst-path',
  readyForOpenTypstPaths: 'tylina:application-lifecycle:ready-for-open-typst-paths'
} as const

export interface ApplicationLifecycleApi {
  onSave?(handler: () => Promise<boolean>): () => void
  onBeforeClose(handler: () => Promise<boolean>): () => void
  onOpenTypstPath(handler: (path: string) => void): () => void
  readyForOpenTypstPaths(): void
  updateWorkspaceState?(workspace: PersistedWorkspaceRecord): void
}
