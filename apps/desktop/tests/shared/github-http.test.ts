import { expect, test, vi } from 'vitest'
import { GitHubHttp } from '../../../../packages/repository/src/github-http'
import { GitHubRepositoryClient } from '../../../../packages/repository/src/github-client'
import { parseGitHubLocation } from '../../../../packages/repository/src/github-location'
import { gitBlobId } from '../../../../packages/repository/src/objects'

test('credentials only reach the GitHub API, never cookies, redirects or arbitrary origins', async () => {
  const request = vi.fn(async () => Response.json({ login: 'test' }))
  const client = new GitHubHttp(request, () => ({ token: 'test-token' }))
  await client.json('/user', new AbortController().signal)
  expect(request).toHaveBeenCalledWith('https://api.github.com/user', expect.objectContaining({
    credentials: 'omit', redirect: 'error', headers: expect.objectContaining({ Authorization: 'Bearer test-token' })
  }))
  await expect(client.json('https://example.com/steal', new AbortController().signal)).rejects.toThrow('endpoint')
  expect(request).toHaveBeenCalledTimes(1)
})

test('authenticated checkout reads verified private blobs without using a public raw URL', async () => {
  const bytes = new TextEncoder().encode('Private content')
  const sha = await gitBlobId(bytes)
  const request = vi.fn(async (url: string | URL | Request) => String(url).includes('/git/trees/')
    ? Response.json({ truncated: false, tree: [{ type: 'blob', path: 'main.typ', sha, size: bytes.length, mode: '100644' }] })
    : new Response(bytes))
  const client = new GitHubRepositoryClient(request, () => ({ token: 'test-token' }))
  const result = await client.checkout({ location: parseGitHubLocation('https://github.com/owner/private'), ref: 'main', commit: 'a'.repeat(40), tree: 'b'.repeat(40) },
    { files: 10, fileBytes: 1024, totalBytes: 1024 }, new AbortController().signal)
  expect(result.files[0].bytes).toEqual(bytes)
  expect(request.mock.calls.every(([url]) => new URL(String(url)).origin === 'https://api.github.com')).toBe(true)
})
