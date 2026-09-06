import type { RepositoryProvider } from '@tylina/editor-host/workspace-address'
import { parseGitHubLocation } from './github-location'
import { parseGitLabLocation } from './gitlab-location'

export function parseRepositoryLocation(url: string, provider?: RepositoryProvider) {
  if (provider !== undefined && provider !== 'github' && provider !== 'gitlab') throw new Error('Unknown repository platform')
  const hostname = new URL(url).hostname
  const known = hostname === 'github.com' ? 'github' : hostname === 'gitlab.com' ? 'gitlab' : undefined
  if (known && provider && known !== provider) throw new Error('The repository URL belongs to a different platform')
  const selected = provider ?? known
  if (!selected) throw new Error('Choose the repository platform for this instance')
  return selected === 'github' ? { provider: selected, location: parseGitHubLocation(url) }
    : { provider: selected, location: parseGitLabLocation(url) }
}
