import { afterEach, expect, test, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GitLabRepositoryClient, parseGitLabLocation } from '../../../../packages/repository/src/gitlab'

const roots: string[] = []
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })
const signal = () => new AbortController().signal
const limits = { files: 200, fileBytes: 1024, totalBytes: 32 * 1024 }

test('GitLab locations preserve the instance, nested namespace, case and encoded paths', () => {
  expect(parseGitLabLocation('https://git.example.org:8443/Group/Sub/Project/-/blob/feature/slides/examples/中文%20%25.typ')).toEqual({
    origin: 'https://git.example.org:8443', project: 'Group/Sub/Project',
    url: 'https://git.example.org:8443/Group/Sub/Project', kind: 'blob',
    tail: ['feature', 'slides', 'examples', '中文 %.typ']
  })
  expect(parseGitLabLocation('https://gitlab.com/group/project.git').project).toBe('group/project')
})

test.each(['http://gitlab.com/g/p', 'https://token@gitlab.com/g/p', 'https://gitlab.com/p',
  'https://gitlab.com/g/p/-/issues/1', 'https://gitlab.com/g%2Fh/p', 'https://gitlab.com/g/p/-/blob',
  'https://gitlab.com/g/p/-/blob/main/a%00.typ', 'https://gitlab.com/g/p/-/blob/main/a%5Cb.typ'])('rejects invalid GitLab location %s', (url) => {
  expect(() => parseGitLabLocation(url)).toThrow()
})

function repository() {
  const root = mkdtempSync(join(tmpdir(), 'tylina-gitlab-')); roots.push(root)
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
  git('init', '-q'); git('config', 'user.name', 'Tylina Test'); git('config', 'user.email', 'test@example.invalid')
  mkdirSync(join(root, 'examples'))
  mkdirSync(join(root, 'other'))
  writeFileSync(join(root, 'other/readme.txt'), 'Another subtree')
  for (let index = 0; index < 100; index++) writeFileSync(join(root, `file-${index}.txt`), `File ${index}\r\n`)
  writeFileSync(join(root, 'examples/中文 %.typ'), '\ufeff= GitLab\r\n\n正文。\r')
  writeFileSync(join(root, 'binary.bin'), new Uint8Array([0, 255, 13, 10]))
  writeFileSync(join(root, 'run.sh'), '#!/bin/sh\n', { mode: 0o755 })
  git('add', '.'); git('commit', '-qm', 'Real Git fixture')
  const commit = git('rev-parse', 'HEAD'), tree = git('rev-parse', 'HEAD^{tree}')
  const entries = git('-c', 'core.quotePath=false', 'ls-tree', '-rt', 'HEAD').split('\n').map((line) => {
    const [metadata, path] = line.split('\t'), [mode, type, id] = metadata.split(' ')
    return { mode, type, id, path, name: path.split('/').at(-1) }
  })
  const request = vi.fn(async (input: string | URL | Request, options?: RequestInit) => {
    options?.signal?.throwIfAborted()
    const url = new URL(String(input)), path = decodeURIComponent(url.pathname)
    if (path.endsWith('/repository/commits/main') || path.endsWith('/repository/commits/feature/slides')) return Response.json({ id: commit })
    if (path.includes('/repository/commits/')) return Response.json({}, { status: 404 })
    if (path.endsWith('/repository/tree')) {
      expect(url.searchParams.get('ref')).toBe(commit)
      const start = (Number(url.searchParams.get('page')) - 1) * 100
      return Response.json(entries.slice(start, start + 100))
    }
    if (path.endsWith('/raw')) {
      const oid = path.split('/').at(-2)!, entry = entries.find((item) => item.id === oid)!
      return new Response(readFileSync(join(root, entry.path)))
    }
    return Response.json({ default_branch: 'main' })
  })
  return { root, commit, tree, entries, request, client: new GitLabRepositoryClient(request) }
}

test('resolves slash-containing refs through Git and downloads a complete, hash-checked paginated checkout', async () => {
  const fixture = repository()
  const revision = await fixture.client.resolve({ url: 'https://git.example.org/group/sub/project/-/blob/feature/slides/examples/中文%20%25.typ' }, signal())
  expect(revision).toMatchObject({ ref: 'feature/slides', commit: fixture.commit, main: 'examples/中文 %.typ' })
  const result = await fixture.client.checkout(revision, limits, signal())
  expect(result.checkout).toMatchObject({ provider: 'gitlab', tree: fixture.tree, commit: fixture.commit })
  expect(result.files).toHaveLength(104)
  expect(result.files.find((file) => file.path === 'examples/中文 %.typ')!.bytes).toEqual(new Uint8Array(readFileSync(join(fixture.root, 'examples/中文 %.typ'))))
  expect(result.checkout.files.find((file) => file.path === 'run.sh')?.mode).toBe('100755')
  expect(fixture.request.mock.calls.filter(([url]) => String(url).includes('/repository/tree?'))).toHaveLength(2)
  for (const [url, options] of fixture.request.mock.calls) {
    expect(new URL(String(url)).origin).toBe('https://git.example.org')
    expect(options).toMatchObject({ credentials: 'omit', redirect: 'error', cache: 'no-store' })
  }
})

test('missing pages, corrupt blobs and size overflows fail without returning a partial checkout', async () => {
  const fixture = repository()
  const revision = await fixture.client.resolve({ url: 'https://gitlab.com/group/project' }, signal())
  await expect(fixture.client.checkout(revision, { ...limits, files: 10 }, signal())).rejects.toThrow('files')
  await expect(fixture.client.checkout(revision, { ...limits, totalBytes: 3 }, signal())).rejects.toThrow('size')
  const request = vi.fn(async (input: string | URL | Request, options?: RequestInit) => String(input).endsWith('/raw')
    ? new Response('corrupt') : fixture.request(input, options))
  await expect(new GitLabRepositoryClient(request).checkout(revision, limits, signal())).rejects.toThrow('revision')
  const failure = vi.fn(async (input: string | URL | Request, options?: RequestInit) => String(input).includes('page=2')
    ? Response.json({}, { status: 500 }) : fixture.request(input, options))
  await expect(new GitLabRepositoryClient(failure).checkout(revision, limits, signal())).rejects.toThrow('500')
})

test('credentials are scoped to one instance and account cancellation aborts its requests', async () => {
  const scope = new AbortController()
  const request = vi.fn(async (_input: string | URL | Request, _options?: RequestInit) => Response.json({ id: 'a'.repeat(40) }))
  const client = new GitLabRepositoryClient(request, () => ({ origin: 'https://private.example.org', token: 'test-secret', signal: scope.signal }))
  await client.resolve({ url: 'https://gitlab.com/group/project', ref: 'main' }, signal())
  expect(request.mock.calls[0][1]!.headers).not.toHaveProperty('Authorization')
  await client.resolve({ url: 'https://private.example.org/group/project', ref: 'main' }, signal())
  expect(request.mock.calls[1][1]!.headers).toHaveProperty('Authorization', 'Bearer test-secret')
  expect(request.mock.calls[1][1]!.signal!.aborted).toBe(false)
  scope.abort()
  expect(request.mock.calls[1][1]!.signal!.aborted).toBe(true)
})

test('subtree identities are validated at their paths, not merely found somewhere in the tree', async () => {
  const fixture = repository()
  const directories = fixture.entries.filter((entry) => entry.type === 'tree')
  const [left, right] = directories.map((entry) => entry.id)
  directories[0].id = right; directories[1].id = left
  const revision = await fixture.client.resolve({ url: 'https://gitlab.com/group/project' }, signal())
  await expect(fixture.client.checkout(revision, limits, signal())).rejects.toThrow('revision')
})

test('one failed blob download cancels and joins other in-flight downloads', async () => {
  const fixture = repository()
  const revision = await fixture.client.resolve({ url: 'https://gitlab.com/group/project' }, signal())
  let started = 0, cancelled = 0
  const request = async (input: string | URL | Request, options?: RequestInit) => {
    if (!String(input).endsWith('/raw')) return fixture.request(input, options)
    if (++started === 1) return new Response('corrupt')
    return new Promise<Response>((_resolve, reject) => options?.signal?.addEventListener('abort', () => {
      cancelled++; reject(new DOMException('Aborted', 'AbortError'))
    }, { once: true }))
  }
  await expect(new GitLabRepositoryClient(request).checkout(revision, limits, signal())).rejects.toThrow('revision')
  expect(started).toBe(4)
  expect(cancelled).toBe(3)
})

test('an encoded slash in a ref remains distinct from the explicit main file', async () => {
  const fixture = repository()
  const revision = await fixture.client.resolve({ url: 'https://gitlab.com/group/project/-/blob/feature%2Fslides/examples/中文%20%25.typ' }, signal())
  expect(revision).toMatchObject({ ref: 'feature/slides', main: 'examples/中文 %.typ' })
})

test.each(['symlink', 'submodule', 'duplicate', 'missing-directory', 'escaping-path', 'depth'])('rejects an unsupported or incomplete tree before downloading any blob: %s', async (kind) => {
  const fixture = repository()
  const file = fixture.entries.find((entry) => entry.type === 'blob')!
  if (kind === 'symlink') file.mode = '120000'
  if (kind === 'submodule') { file.mode = '160000'; file.type = 'commit' }
  if (kind === 'duplicate') fixture.entries.push({ ...file })
  if (kind === 'missing-directory') fixture.entries.splice(fixture.entries.findIndex((entry) => entry.type === 'tree'), 1)
  if (kind === 'escaping-path') file.path = '../outside.typ'
  if (kind === 'depth') file.path = Array(67).fill('nested').join('/')
  const revision = await fixture.client.resolve({ url: 'https://gitlab.com/group/project' }, signal())
  await expect(fixture.client.checkout(revision, limits, signal())).rejects.toThrow()
  expect(fixture.request.mock.calls.some(([input]) => String(input).endsWith('/raw'))).toBe(false)
})
