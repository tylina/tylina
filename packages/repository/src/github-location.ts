import { isCanonicalVirtualWorkspaceRelativePath } from '@tylina/editor-host/virtual-workspace-path'

export interface GitHubLocation {
  owner: string
  name: string
  url: string
  /** GitHub blob URLs do not delimit branch names containing slashes. Resolve against Git first. */
  tail?: string[]
  kind?: 'blob' | 'tree'
}
export function parseGitHubLocation(input: string): GitHubLocation {
  const url = new URL(input)
  if (url.protocol !== 'https:' || url.hostname !== 'github.com' || url.port || url.username || url.password) {
    throw new Error('Use an HTTPS github.com repository or file URL')
  }
  const segments = url.pathname.split('/').filter(Boolean).map(decodeURIComponent)
  const [owner, repository, kind, ...tail] = segments
  const name = repository?.endsWith('.git') ? repository.slice(0, -4) : repository
  for (const value of [owner, name, ...tail]) {
    if (!value || !isCanonicalVirtualWorkspaceRelativePath(value) || value.includes('\0')) throw new Error('Invalid GitHub path')
  }
  if (owner.includes('/') || name.includes('/') || (kind && kind !== 'blob' && kind !== 'tree')) throw new Error('Use a GitHub repository, tree or blob URL')
  if (kind && !tail.length) throw new Error('The GitHub URL is missing its branch')
  return { owner, name, url: `https://github.com/${encodeURIComponent(owner.toLowerCase())}/${encodeURIComponent(name.toLowerCase())}`,
    tail: kind ? tail : undefined, kind: kind as 'blob' | 'tree' | undefined }
}

export function githubApiPath(location: GitHubLocation): string {
  return `/repos/${encodeURIComponent(location.owner)}/${encodeURIComponent(location.name)}`
}
