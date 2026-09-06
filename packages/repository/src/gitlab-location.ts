import { isCanonicalVirtualWorkspaceRelativePath } from '@tylina/editor-host/virtual-workspace-path'

export interface GitLabLocation {
  origin: string
  project: string
  url: string
  kind?: 'blob' | 'tree'
  tail?: string[]
}

/** GitLab uses /-/ to separate an arbitrary-depth project namespace from its file route. */
export function parseGitLabLocation(input: string): GitLabLocation {
  const url = new URL(input)
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Use an HTTPS GitLab repository or file URL')
  const segments = url.pathname.split('/').filter(Boolean).map(decodeURIComponent)
  const delimiter = segments.indexOf('-')
  const project = delimiter < 0 ? segments : segments.slice(0, delimiter)
  const kind = delimiter < 0 ? undefined : segments[delimiter + 1]
  const tail = delimiter < 0 ? undefined : segments.slice(delimiter + 2)
  if (project.length < 2 || (kind !== undefined && kind !== 'blob' && kind !== 'tree') || (delimiter >= 0 && !tail?.length)) {
    throw new Error('Use a GitLab repository, tree or blob URL')
  }
  if (project.at(-1)?.endsWith('.git')) project[project.length - 1] = project.at(-1)!.slice(0, -4)
  for (const segment of [...project, ...(tail ?? [])]) {
    if (!isCanonicalVirtualWorkspaceRelativePath(segment) || segment.includes('\0')) throw new Error('Invalid GitLab path')
  }
  if (project.some((segment) => segment.includes('/'))) throw new Error('Invalid GitLab project path')
  return { origin: url.origin, project: project.join('/'), url: `${url.origin}/${project.map(encodeURIComponent).join('/')}`,
    kind: kind as GitLabLocation['kind'], tail }
}

export function gitlabApiPath(location: GitLabLocation): string {
  return `/api/v4/projects/${encodeURIComponent(location.project)}`
}
