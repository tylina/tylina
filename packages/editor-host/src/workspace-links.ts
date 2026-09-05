import type { WorkspaceView } from './workspace-address'

export interface WorkspaceLinkOpenRequest {
  id: string
  url: string
  ref?: string
  main?: string
  view?: WorkspaceView
}
export interface WorkspaceLinksApi {
  onShow(handler: (mode: 'open' | 'share') => void): () => void
  onProgress(handler: (progress: { id: string; completed: number; total: number; finished?: boolean }) => void): () => void
  open(request: WorkspaceLinkOpenRequest): Promise<boolean>
  cancel(id: string): void
  share(): Promise<{ local: string; remote?: string }>
}
