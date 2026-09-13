import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { realpath, mkdtemp, mkdir, writeFile, readFile, readdir, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { cloneRepository, repositoryCloneAddress } from '../src/git/repository-clone'
import { runGit } from '../src/git/process'

let root: string, origin: string, parent: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'tylina-clone-'))
  origin = join(root, 'origin'); parent = join(root, 'copies')
  await mkdir(origin); await mkdir(parent)
  const config = join(root, 'gitconfig')
  await writeFile(config, `[user]\nname = Clone Test\nemail = clone@example.test\n[url "${pathToFileURL(origin).href}"]\ninsteadOf = https://github.com/test/project\n`)
  vi.stubEnv('GIT_CONFIG_GLOBAL', config)
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1')
  await runGit(origin, ['init', '-b', 'main'])
  await mkdir(join(origin, 'notes'))
  await writeFile(join(origin, 'notes', 'main.typ'), 'Original $alpha$.\n')
  await runGit(origin, ['add', '.']); await runGit(origin, ['commit', '-m', 'Initial'])
  await runGit(origin, ['tag', 'v1'])
  await runGit(origin, ['checkout', '-b', 'feature/math'])
  await writeFile(join(origin, 'notes', 'main.typ'), 'Branch $beta$.\n')
  await runGit(origin, ['commit', '-am', 'Branch change'])
  await runGit(origin, ['checkout', 'main'])
})
afterEach(async () => { vi.unstubAllEnvs(); await rm(root, { recursive: true, force: true }) })
const request = (values = {}) => ({ id: 'test', url: 'https://github.com/test/project', ...values })
const signal = () => new AbortController().signal

test('clones a complete Git workspace and opens slash-named branches from file links', async () => {
  const result = await cloneRepository(request({ url: 'https://github.com/test/project/blob/feature/math/notes/main.typ', directory: 'notes' }), parent, signal())
  expect(await readFile(result.mainFilePath!, 'utf8')).toBe('Branch $beta$.\n')
  expect((await runGit(result.rootPath, ['branch', '--show-current'])).toString().trim()).toBe('feature/math')
  expect((await runGit(result.rootPath, ['rev-list', '--count', 'HEAD'])).toString().trim()).toBe('2')
  expect((await runGit(result.rootPath, ['status', '--porcelain'])).length).toBe(0)
  expect(result.main).toBe('main.typ')
})

test('honors a Tylina link and explicit revision, without overwriting an existing folder', async () => {
  await mkdir(join(parent, 'project'))
  await writeFile(join(parent, 'project', 'keep'), 'Keep me')
  const url = new URL('https://tylina.github.io/')
  for (const [key, value] of Object.entries({ repo: 'https://github.com/test/project', ref: 'feature/math', dir: 'notes', main: 'main.typ', view: 'split' })) url.searchParams.set(key, value)
  const result = await cloneRepository(request({ url: url.href, ref: 'v1' }), parent, signal())
  expect(result.repositoryPath).toBe(await realpath(join(parent, 'project-1')))
  expect(await readFile(result.mainFilePath!, 'utf8')).toBe('Original $alpha$.\n')
  expect(await readFile(join(parent, 'project', 'keep'), 'utf8')).toBe('Keep me')
  expect(result.view).toBe('split')
  expect((await runGit(result.rootPath, ['status', '--porcelain'])).length).toBe(0)
})

test('failed revisions and missing files clean up only the newly created clone', async () => {
  await mkdir(join(parent, 'keep'))
  await expect(cloneRepository(request({ ref: 'missing' }), parent, signal())).rejects.toThrow('not found')
  await expect(cloneRepository(request({ main: 'absent.typ' }), parent, signal())).rejects.toThrow()
  expect(await readdir(parent)).toEqual(['keep'])
})

test('rejects paths escaping through a repository symlink', async () => {
  await writeFile(join(root, 'outside.typ'), 'Private')
  await symlink(join(root, 'outside.typ'), join(origin, 'outside.typ'))
  await runGit(origin, ['add', '.']); await runGit(origin, ['commit', '-m', 'Symlink'])
  await expect(cloneRepository(request({ main: 'outside.typ' }), parent, signal())).rejects.toThrow('leaves')
  expect(await readFile(join(root, 'outside.typ'), 'utf8')).toBe('Private')
  expect(await readdir(parent)).toEqual([])
})

test('an aborted request never creates a checkout', async () => {
  const abort = new AbortController(); abort.abort()
  await expect(cloneRepository(request(), parent, abort.signal)).rejects.toThrow()
  expect(await readdir(parent)).toEqual([])
})

test('shares platform parsing and rejects local addresses and traversal', () => {
  expect(repositoryCloneAddress(request({ url: 'https://gitlab.example.org/team/sub/project/-/tree/feature/math', provider: 'gitlab' })).location.url)
    .toBe('https://gitlab.example.org/team/sub/project')
  expect(() => repositoryCloneAddress(request({ url: 'https://tylina.github.io/?workspace=local' }))).toThrow('browser-local')
  expect(() => repositoryCloneAddress(request({ directory: '../outside' }))).toThrow('relative')
  expect(() => repositoryCloneAddress(request({ url: 'file:///tmp/repo' }))).toThrow()
})
