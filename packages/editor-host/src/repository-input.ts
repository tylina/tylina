import type { RepositoryProvider } from './workspace-address'

export type RepositoryInputPlatform = 'link' | RepositoryProvider

/** The selected site owns relative project paths; a pasted absolute URL must belong to that site. */
export function repositoryInputAddress(value: string, platform: RepositoryInputPlatform, site = 'https://gitlab.com'): { url: string; provider?: RepositoryProvider } {
  if (platform === 'link') return { url: new URL(value.trim()).href }
  if (platform !== 'github' && platform !== 'gitlab') throw new Error('Choose a repository platform')
  const origin = new URL(platform === 'github' ? 'https://github.com' : site.trim())
  if (origin.protocol !== 'https:' || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) {
    throw new Error('Use an HTTPS site origin, for example https://gitlab.com')
  }
  if (!value.trim()) throw new Error('Enter a repository path or URL')
  const url = new URL(value.trim(), origin)
  if (url.origin !== origin.origin || url.username || url.password) throw new Error('The repository URL does not belong to the selected site')
  return { url: url.href, provider: platform }
}
