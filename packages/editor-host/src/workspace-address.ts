import { isCanonicalVirtualWorkspaceRelativePath } from './virtual-workspace-path'

export type WorkspaceView = 'document' | 'split' | 'slides'
export type WorkspaceAddress = {
  target: { kind: 'local'; id: string } | { kind: 'repository'; url: string; ref?: string }
  main?: string | null
  file?: string | null
  view?: WorkspaceView
}

const keys = ['workspace', 'repo', 'ref', 'main', 'file', 'view'] as const

/** Query routes also work on static hosts and when the application is mounted below /app/. */
export function parseWorkspaceAddress(url: URL): WorkspaceAddress | null {
  const query = url.searchParams
  for (const key of keys) if (query.getAll(key).length > 1) throw new Error(`Duplicate address parameter: ${key}`)
  const id = query.get('workspace')
  const repository = query.get('repo')
  if (id !== null && repository !== null) throw new Error('Choose one workspace in the address')
  if (id === null && repository === null) return null
  if (id !== null && (!id || id.length > 128 || !isCanonicalVirtualWorkspaceRelativePath(id) || id.includes('/'))) {
    throw new Error('Invalid local workspace address')
  }
  const path = (key: 'main' | 'file') => {
    const value = query.get(key)
    if (value === null) return undefined
    if (value === '') return null
    if (!isCanonicalVirtualWorkspaceRelativePath(value) || value.includes('\0')) throw new Error(`Invalid ${key} file path`)
    return value
  }
  const view = query.get('view')
  if (view !== null && view !== 'document' && view !== 'split' && view !== 'slides') throw new Error('Unknown document view')
  return {
    target: id !== null ? { kind: 'local', id } : { kind: 'repository', url: repository!, ref: query.get('ref') ?? undefined },
    main: path('main'), file: path('file'), view: view ?? undefined
  }
}

export function writeWorkspaceAddress(base: URL, address: WorkspaceAddress): URL {
  const url = new URL(base)
  for (const key of keys) url.searchParams.delete(key)
  if (address.target.kind === 'local') url.searchParams.set('workspace', address.target.id)
  else {
    url.searchParams.set('repo', address.target.url)
    if (address.target.ref !== undefined) url.searchParams.set('ref', address.target.ref)
  }
  if (address.main !== undefined) url.searchParams.set('main', address.main ?? '')
  if (address.file !== undefined) url.searchParams.set('file', address.file ?? '')
  if (address.view !== undefined) url.searchParams.set('view', address.view)
  parseWorkspaceAddress(url)
  return url
}

export interface RepositoryCheckout {
  provider: 'github' | 'gitlab'
  url: string
  ref: string
  commit: string
  tree: string
  files: { path: string; sha: string; mode: '100644' | '100755' }[]
}

/** Provider metadata is separate from canonical source and never exported into user files. */
export interface WorkspaceAddressRecord {
  rootPath: string
  id: string
  remoteKey?: string
  checkout?: RepositoryCheckout
}

export function repositoryWorkspaceKey(url: string, ref: string): string {
  return JSON.stringify([url, ref])
}

export function repositoryShareAddress(address: WorkspaceAddress, checkout: RepositoryCheckout): WorkspaceAddress {
  const files = new Set(checkout.files.map((file) => file.path))
  const published = (path: string | null | undefined) => path == null || files.has(path) ? path : null
  return { ...address, target: { kind: 'repository', url: checkout.url, ref: checkout.commit },
    main: published(address.main), file: published(address.file) ?? undefined }
}
