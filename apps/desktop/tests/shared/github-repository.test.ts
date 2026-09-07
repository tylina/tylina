import { expect, test, vi } from 'vitest'
import { GitHubRepositoryClient, parseGitHubLocation, gitBlobId } from '../../../../packages/repository/src/github'

const commit = 'a'.repeat(40), tree = 'b'.repeat(40)
const revision = { location: parseGitHubLocation('https://github.com/Owner/Repo'), ref: 'main', commit, tree }
const limits = { files: 10, fileBytes: 1024, totalBytes: 2048 }
const signal = () => new AbortController().signal

test('resolves branch names containing slashes independently from the main file', async () => {
  const request = vi.fn(async (url: string | URL | Request) => decodeURIComponent(String(url)).endsWith('/commits/feature/slides')
    ? Response.json({ sha: commit, commit: { tree: { sha: tree } } }) : Response.json({}, { status: 404 }))
  const client = new GitHubRepositoryClient(request)
  const resolved = await client.resolve({ url: 'https://github.com/Owner/Repo/blob/feature/slides/examples/%E4%B8%AD%E6%96%87.typ' }, signal())
  expect(resolved.ref).toBe('feature/slides')
  expect(resolved.main).toBe('examples/中文.typ')
  expect(resolved.location.url).toBe('https://github.com/owner/repo')
})

test.each(['http://github.com/a/b', 'https://github.com.evil.test/a/b', 'https://secret@github.com/a/b',
  'https://github.com/a/b/issues/1', 'https://github.com/a%2Fb/c'])('rejects non-repository URLs %s', (url) => {
  expect(() => parseGitHubLocation(url)).toThrow()
})

test('downloads pinned bytes, verifies Git hashes and retains executable modes', async () => {
  const bytes = new TextEncoder().encode('Hello 中文\r\n')
  const sha = await gitBlobId(bytes)
  const request = vi.fn(async (url: string | URL | Request) => String(url).includes('api.github.com')
    ? Response.json({ truncated: false, tree: [{ path: '中文 %.typ', type: 'blob', mode: '100755', size: bytes.length, sha }] })
    : new Response(bytes))
  const result = await new GitHubRepositoryClient(request).checkout(revision, limits, signal())
  expect(result.files[0].bytes).toEqual(bytes)
  expect(result.checkout.files[0].mode).toBe('100755')
  expect(String(request.mock.calls[1][0])).toContain(`/${commit}/%E4%B8%AD%E6%96%87%20%25.typ`)
})

test.each([
  { truncated: true, tree: [] },
  { truncated: false, tree: [{ path: 'external', type: 'commit', mode: '160000', sha: commit }] },
  { truncated: false, tree: [{ path: '../escape.typ', type: 'blob', mode: '100644', size: 1, sha: commit }] },
  { truncated: false, tree: [{ path: 'large.typ', type: 'blob', mode: '100644', size: 9999, sha: commit }] }
])('rejects incomplete or unsupported trees before downloading files', async (tree) => {
  const request = vi.fn(async () => Response.json(tree))
  await expect(new GitHubRepositoryClient(request).checkout(revision, limits, signal())).rejects.toThrow()
  expect(request).toHaveBeenCalledTimes(1)
})

test('a wrong blob is rejected instead of silently changing the repository snapshot', async () => {
  const request = vi.fn(async (url: string | URL | Request) => String(url).includes('api.github.com')
    ? Response.json({ truncated: false, tree: [{ path: 'main.typ', type: 'blob', mode: '100644', size: 4, sha: commit }] })
    : new Response('oops'))
  await expect(new GitHubRepositoryClient(request).checkout(revision, limits, signal())).rejects.toThrow('does not match')
})

test('a failed download aborts its siblings and waits for their cleanup', async () => {
  const sha = await gitBlobId(new TextEncoder().encode('good'))
  let cancelled = false
  const request = vi.fn(async (url: string | URL | Request, options?: RequestInit) => {
    if (String(url).includes('api.github.com')) return Response.json({ truncated: false,
      tree: ['first.typ', 'pending.typ'].map((path) => ({ path, type: 'blob', mode: '100644', size: 4, sha })) })
    if (String(url).endsWith('first.typ')) return new Response('oops')
    return new Promise<Response>((_resolve, reject) => options?.signal?.addEventListener('abort', () => {
      cancelled = true
      reject(new DOMException('Aborted', 'AbortError'))
    }, { once: true }))
  })
  await expect(new GitHubRepositoryClient(request).checkout(revision, limits, signal())).rejects.toThrow('does not match')
  expect(cancelled).toBe(true)
})

test('tree URLs can select a branch and folder without treating the folder as a main file', async () => {
  const request = vi.fn(async (url: string | URL | Request) => decodeURIComponent(String(url)).endsWith('/commits/main')
    ? Response.json({ sha: commit, commit: { tree: { sha: tree } } }) : Response.json({}, { status: 404 }))
  const resolved = await new GitHubRepositoryClient(request).resolve({ url: 'https://github.com/Owner/Repo/tree/main/examples' }, signal())
  expect(resolved.ref).toBe('main')
  expect(resolved.main).toBeUndefined()
})

test('a subdirectory import fetches only its tree and the chosen main bytes', async () => {
  const bytes = new TextEncoder().encode('#include "body.typ"')
  const sha = await gitBlobId(bytes), subtree = 'c'.repeat(40)
  const request = vi.fn(async (url: string | URL | Request) => {
    const address = String(url)
    if (address.endsWith(`/git/trees/${tree}`)) return Response.json({ tree: [
      { path: 'paper', type: 'tree', sha: subtree }, { path: 'huge', type: 'tree', sha: 'd'.repeat(40) }
    ] })
    if (address.endsWith(`/git/trees/${subtree}?recursive=1`)) return Response.json({ truncated: false, tree: [
      { path: 'main.typ', type: 'blob', mode: '100644', size: bytes.length, sha },
      { path: 'body.typ', type: 'blob', mode: '100644', size: bytes.length, sha },
      { path: 'large.bin', type: 'blob', mode: '100644', size: 999999999, sha },
      { path: 'vendor', type: 'commit', mode: '160000', sha }
    ] })
    expect(address).toBe(`https://raw.githubusercontent.com/Owner/Repo/${commit}/paper/main.typ`)
    return new Response(bytes)
  })
  const result = await new GitHubRepositoryClient(request).checkout(revision,
    { ...limits, directory: 'paper', dependenciesOnly: true, main: 'main.typ' }, signal())
  expect(result.files.map((file) => file.path)).toEqual(['main.typ'])
  expect(result.checkout.directory).toBe('paper')
  expect(result.checkout.materialized).toEqual(['main.typ'])
  expect(result.checkout.files.map((file) => file.path)).toEqual(['main.typ', 'body.typ', 'large.bin'])
  expect(request).toHaveBeenCalledTimes(3)
})
