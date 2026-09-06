import type { WorkspaceView, RepositoryProvider, WorkspaceAddress } from './workspace-address'

export interface WorkspaceLinkOpenRequest {
  id: string
  url: string
  provider?: RepositoryProvider
  ref?: string
  main?: string | null
  view?: WorkspaceView
}
export interface WorkspaceLinksApi {
  onShow(handler: (mode: 'open' | 'share') => void): () => void
  onProgress(handler: (progress: { id: string; completed: number; total: number; finished?: boolean }) => void): () => void
  open(request: WorkspaceLinkOpenRequest): Promise<boolean>
  cancel(id: string): void
  share(): Promise<{ local: string; remote?: string }>
}

/** Explicit open options override a pasted address; absent options retain the link's intent. */
export function workspaceLinkAddress(request: WorkspaceLinkOpenRequest, linked: WorkspaceAddress | null): WorkspaceAddress {
  const address = linked ?? { target: { kind: 'repository' as const, url: request.url, ref: request.ref, provider: request.provider } }
  return { ...address,
    target: address.target.kind === 'repository' && request.ref !== undefined ? { ...address.target, ref: request.ref } : address.target,
    main: request.main !== undefined ? request.main : address.main,
    view: request.view ?? address.view }
}
