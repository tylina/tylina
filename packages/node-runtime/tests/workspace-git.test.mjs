import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { access, chmod, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { afterEach, test } from 'vitest'
import { createNodeWorkspaceGitService } from '../src/git/index.ts'
import { runPreparedGitTransaction } from '../src/git/process.ts'

const temporaryRoots = []
afterEach(async () => {
  await Promise.all(temporaryRoots.splice(0).map((path) => rm(path, { recursive: true, force: true })))
})

function git(cwd, ...args) {
  return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

function gitBytes(cwd, ...args) {
  return execFileSync('git', ['-C', cwd, ...args], { encoding: 'buffer', stdio: ['ignore', 'pipe', 'pipe'] })
}

async function temporaryDirectory() {
  const root = await mkdtemp(join(tmpdir(), 'tylina-git-'))
  temporaryRoots.push(root)
  return root
}

async function setAuthor(root) {
  git(root, 'config', 'user.name', 'Tylina Test')
  git(root, 'config', 'user.email', 'test@example.invalid')
}

function gitMayFail(cwd, ...args) {
  return spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

test('local Git preserves reviewed bytes, executable modes, and real history objects', async () => {
  const root = await temporaryDirectory()
  const service = createNodeWorkspaceGitService()
  const textBytes = Buffer.from('\ufeff#set page(width: 200pt)\r\nHello\r\n')
  const binaryBytes = Buffer.from([0, 255, 16, 1, 0])
  const executableBytes = Buffer.from('#!/bin/sh\r\nprintf ok\r\n')
  const newlineName = 'line\nbreak.typ'
  await writeFile(join(root, 'main.typ'), textBytes)
  await writeFile(join(root, 'image.dat'), binaryBytes)
  await writeFile(join(root, 'run.sh'), executableBytes)
  await chmod(join(root, 'run.sh'), 0o755)
  await symlink('main.typ', join(root, 'main-link.typ'))
  await writeFile(join(root, newlineName), Buffer.from('newline path\r\n'))
  const oddName = '-draft;$(touch nope).typ'
  await writeFile(join(root, oddName), Buffer.from('literal path\r\n'))
  const platformNames = process.platform === 'win32' ? [] : ['back\\slash.typ']
  await Promise.all(platformNames.map((name) => writeFile(join(root, name), Buffer.from('native filename\n'))))

  let status = await service.status(root)
  assert.equal(status.repository, false)
  await service.initialize(root)
  await setAuthor(root)
  status = await service.status(root)
  assert.equal(status.repository, true)
  assert.equal(status.rootPath, await realpath(root))
  assert.equal(status.repoRootPath, await realpath(root))
  assert.ok(status.unstaged.some(({ path }) => path === oddName))

  const oldRevision = status.revision
  const oldChanges = status.unstaged
  await writeFile(join(root, 'main.typ'), Buffer.from('\ufeffchanged\r\n'))
  await assert.rejects(
    service.stage({ rootPath: root, revision: oldRevision, changes: oldChanges }),
    /Git changed while you were reviewing it/
  )

  status = await service.status(root)
  const mainChange = status.unstaged.find(({ path }) => path === 'main.typ')
  assert.ok(mainChange)
  const previous = await service.diff({ rootPath: root, change: mainChange, area: 'unstaged' })
  assert.equal(previous.before, null)
  assert.equal(previous.after.text, '\ufeffchanged\r\n')
  const selected = status.unstaged
  await service.stage({ rootPath: root, revision: status.revision, changes: selected })

  status = await service.status(root)
  assert.equal(status.staged.length, selected.length)
  assert.equal(status.unstaged.length, 0)
  const binary = await service.diff({
    rootPath: root,
    change: status.staged.find(({ path }) => path === 'image.dat'),
    area: 'staged'
  })
  assert.equal(binary.after.text, null)
  assert.equal(binary.after.size, binaryBytes.length)

  await service.unstage({ rootPath: root, revision: status.revision, paths: status.staged.map(({ path }) => path) })
  status = await service.status(root)
  assert.equal(status.staged.length, 0)
  assert.equal(status.unstaged.length, selected.length)
  assert.deepEqual(await readFile(join(root, 'main.typ')), Buffer.from('\ufeffchanged\r\n'))

  await service.stage({ rootPath: root, revision: status.revision, changes: status.unstaged })
  status = await service.status(root)
  await service.commit({
    rootPath: root,
    revision: status.revision,
    message: 'Keep exact workspace bytes',
    author: { name: 'Tylina Test', email: 'test@example.invalid' }
  })

  const head = git(root, 'rev-parse', 'HEAD')
  const mainOid = git(root, 'rev-parse', 'HEAD:main.typ')
  assert.deepEqual(gitBytes(root, 'cat-file', 'blob', mainOid), Buffer.from('\ufeffchanged\r\n'))
  assert.match(git(root, 'ls-tree', 'HEAD', '--', 'run.sh'), /^100755 blob /)
  assert.match(git(root, 'ls-tree', 'HEAD', '--', 'main-link.typ'), /^120000 blob /)
  assert.deepEqual(gitBytes(root, 'cat-file', 'blob', git(root, 'rev-parse', 'HEAD:main-link.typ')), Buffer.from('main.typ'))
  assert.equal(service.author().name, 'Tylina Test')

  const page = await service.history.list({ rootPath: root })
  assert.equal(page.commits.length, 1)
  assert.equal(page.commits[0].oid, head)
  const detail = await service.history.read({ rootPath: root, oid: head })
  assert.equal(detail.commit.message, 'Keep exact workspace bytes\n')
  assert.deepEqual(new Set(detail.changes.map(({ path }) => path)),
    new Set(['main.typ', 'image.dat', 'run.sh', 'main-link.typ', newlineName, oddName, ...platformNames]))
  const historical = await service.history.diff({ rootPath: root, oid: head, path: 'main.typ' })
  assert.equal(historical.after.text, '\ufeffchanged\r\n')
  const historicalPath = await service.history.pathDiff({ rootPath: root, oid: head, path: 'main.typ' })
  assert.equal(historicalPath.after.text, '\ufeffchanged\r\n')
  const historicalBinary = await service.history.diff({ rootPath: root, oid: head, path: 'image.dat' })
  assert.equal(historicalBinary.after.text, null)
  const comparison = await service.history.snapshot({ rootPath: root, oid: head })
  assert.equal(comparison.before.oid, null)
  assert.equal(comparison.before.entries.length, 0)
  assert.equal(comparison.after.oid, head)
  assert.equal(comparison.after.entries.find(({ path }) => path === 'main.typ')?.text, '\ufeffchanged\r\n')
  assert.equal(comparison.after.entries.find(({ path }) => path === 'image.dat')?.contentsBase64,
    binaryBytes.toString('base64'))
  assert.equal(comparison.after.entries.find(({ path }) => path === 'run.sh')?.mode, 0o755)
  assert.equal(comparison.after.entries.some(({ path }) => path === 'main-link.typ'), false)

  await rm(join(root, 'image.dat'))
  status = await service.status(root)
  const deleted = status.unstaged.find(({ path }) => path === 'image.dat')
  assert.deepEqual(deleted, {
    path: 'image.dat', kind: 'deleted', before: binary.after ? git(root, 'rev-parse', 'HEAD:image.dat') : null, after: null
  })
  const deletionDiff = await service.diff({ rootPath: root, change: deleted, area: 'unstaged' })
  assert.equal(deletionDiff.before.text, null)
  assert.equal(deletionDiff.before.size, binaryBytes.length)
  assert.equal(deletionDiff.after, null)
  await service.stage({ rootPath: root, revision: status.revision, changes: [deleted] })
  status = await service.status(root)
  await service.commit({ rootPath: root, revision: status.revision, message: 'Delete binary resource', author: { name: 'Tylina Test', email: 'test@example.invalid' } })
  assert.equal(await service.history.pathDiff({
    rootPath: root, oid: git(root, 'rev-parse', 'HEAD'), path: 'main.typ'
  }), null)
  assert.equal(git(root, 'ls-tree', 'HEAD', '--', 'image.dat'), '')
})

test('an opened repository subfolder and a .git-file worktree keep their actual Git roots', async () => {
  const root = await temporaryDirectory()
  const service = createNodeWorkspaceGitService()
  const repo = join(root, 'repo')
  const nested = join(repo, 'nested')
  const worktree = join(root, 'linked-worktree')
  await mkdir(nested, { recursive: true })
  git(repo, 'init', '--quiet')
  await setAuthor(repo)
  await writeFile(join(nested, 'main.typ'), 'base\n')
  git(repo, 'add', '--', 'nested/main.typ')
  git(repo, 'commit', '-m', 'base')
  const baseHead = git(repo, 'rev-parse', 'HEAD')

  const nestedStatus = await service.status(nested)
  assert.equal(nestedStatus.rootPath, await realpath(nested))
  assert.equal(nestedStatus.repoRootPath, await realpath(repo))
  await service.initialize(nested)
  assert.equal((await service.status(nested)).repoRootPath, await realpath(repo))
  assert.equal(git(repo, 'rev-parse', '--show-toplevel'), await realpath(repo))
  const nestedDetail = await service.history.read({ rootPath: nested, oid: baseHead })
  assert.deepEqual(nestedDetail.changes.map(({ path }) => path), ['main.typ'])
  const nestedComparison = await service.history.snapshot({ rootPath: nested, oid: baseHead })
  assert.deepEqual(nestedComparison.after.entries.map(({ path }) => path), ['main.typ'])
  assert.equal(nestedComparison.after.entries[0]?.text, 'base\n')
  assert.equal((await service.history.pathDiff({
    rootPath: nested, oid: baseHead, path: 'main.typ'
  })).after.text, 'base\n')

  git(repo, 'worktree', 'add', '--quiet', '-b', 'linked', worktree)
  assert.equal((await readFile(join(worktree, '.git'), 'utf8')).startsWith('gitdir:'), true)
  await writeFile(join(worktree, 'nested/main.typ'), 'linked\r\n')
  const worktreeStatus = await service.status(worktree)
  assert.equal(worktreeStatus.repoRootPath, await realpath(worktree))
  await service.stage({ rootPath: worktree, revision: worktreeStatus.revision, changes: worktreeStatus.unstaged })
  const staged = await service.status(worktree)
  await service.commit({ rootPath: worktree, revision: staged.revision, message: 'worktree edit', author: { name: 'T', email: 't@example.invalid' } })
  assert.equal(git(worktree, 'rev-parse', '--show-toplevel'), await realpath(worktree))
  assert.equal(git(repo, 'rev-parse', 'HEAD'), baseHead)
})

test('native status and push follow the configured upstream without forcing divergence', async () => {
  const temporary = await temporaryDirectory()
  const remote = join(temporary, 'remote.git')
  const decoy = join(temporary, 'decoy.git')
  const root = join(temporary, 'repo')
  const trackedRemote = 'publish=target'
  await mkdir(root)
  git(temporary, 'init', '--quiet', '--bare', remote)
  git(temporary, 'init', '--quiet', '--bare', decoy)
  git(root, 'init', '--quiet', '-b', 'main')
  await setAuthor(root)
  await writeFile(join(root, 'main.typ'), 'published\n')
  git(root, 'add', '--', 'main.typ')
  git(root, 'commit', '-m', 'published')
  git(root, 'remote', 'add', 'origin', decoy)
  git(root, 'remote', 'add', trackedRemote, remote)
  git(root, 'push', '--quiet', '--set-upstream', trackedRemote, 'main')
  git(root, 'push', '--quiet', 'origin', 'main')

  const service = createNodeWorkspaceGitService()
  let status = await service.status(root)
  assert.equal(status.remote, remote)
  assert.deepEqual(status.commits, [])
  const published = git(root, 'rev-parse', 'HEAD')
  assert.equal((await service.history.read({ rootPath: root, oid: published })).commit.unpublished, false)

  await writeFile(join(root, 'main.typ'), 'local\n')
  git(root, 'commit', '-am', 'local')
  git(root, 'tag', '-a', 'local-only-tag', '-m', 'local only')
  git(root, 'branch', 'private-only-branch')
  git(root, 'config', 'push.followTags', 'true')
  git(root, 'config', 'push.pushOption', 'unexpected-server-action')
  git(root, 'config', `remote.${trackedRemote}.mirror`, 'true')
  status = await service.status(root)
  assert.deepEqual(status.commits.map(({ message }) => message), ['local\n'])
  assert.equal(status.outgoing, true)
  assert.equal((await service.history.read({ rootPath: root, oid: status.head })).commit.unpublished, true)

  git(root, 'remote', 'set-url', trackedRemote, decoy)
  await assert.rejects(service.push(root), /tracked upstream changed/)
  git(root, 'remote', 'set-url', trackedRemote, remote)
  status = await service.status(root)

  git(root, 'remote', 'set-url', '--add', '--push', trackedRemote, remote)
  git(root, 'remote', 'set-url', '--add', '--push', trackedRemote, decoy)
  status = await service.status(root)
  assert.equal(status.outgoing, false)
  await assert.rejects(service.push(root), /one push destination/)
  git(root, 'config', '--unset-all', `remote.${trackedRemote}.pushurl`)
  status = await service.status(root)

  git(root, 'branch', '--set-upstream-to', 'origin/main')
  await assert.rejects(service.push(root), /tracked upstream changed/)
  git(root, 'branch', '--set-upstream-to', `${trackedRemote}/main`)
  status = await service.status(root)

  git(root, 'update-ref', `refs/remotes/${trackedRemote}/main`, status.head)
  await assert.rejects(service.push(root), /tracked upstream changed/)
  git(root, 'update-ref', `refs/remotes/${trackedRemote}/main`, published)
  status = await service.status(root)

  const trackingBeforeLostAcknowledgment = git(root, 'rev-parse', `refs/remotes/${trackedRemote}/main`)
  git(root, '-c', 'push.pushOption=', 'push', '--quiet', '--no-follow-tags', remote, 'HEAD:refs/heads/main')
  assert.equal(git(root, 'rev-parse', `refs/remotes/${trackedRemote}/main`), trackingBeforeLostAcknowledgment)
  await service.push(root)
  assert.equal(git(remote, 'rev-parse', 'refs/heads/main'), status.head)
  assert.notEqual(gitMayFail(remote, 'show-ref', '--verify', 'refs/tags/local-only-tag').status, 0)
  assert.notEqual(gitMayFail(remote, 'show-ref', '--verify', 'refs/heads/private-only-branch').status, 0)
  status = await service.status(root)
  assert.equal(status.outgoing, false)
  assert.deepEqual(status.commits, [])

  await writeFile(join(root, 'main.typ'), 'second local\n')
  git(root, 'commit', '-am', 'second local')
  status = await service.status(root)
  await service.push(root)
  assert.equal(git(remote, 'rev-parse', 'refs/heads/main'), status.head)

  const other = join(temporary, 'other')
  git(temporary, 'clone', '--quiet', '--branch', 'main', remote, other)
  await setAuthor(other)
  await writeFile(join(other, 'main.typ'), 'remote advance\n')
  git(other, 'commit', '-am', 'remote advance')
  git(other, 'push', '--quiet')
  const remoteHead = git(remote, 'rev-parse', 'refs/heads/main')
  await writeFile(join(root, 'main.typ'), 'diverged local\n')
  git(root, 'commit', '-am', 'diverged local')
  const localHead = git(root, 'rev-parse', 'HEAD')

  await service.status(root)
  await assert.rejects(service.push(root), /fetch first|non-fast-forward|rejected/i)
  assert.equal(git(remote, 'rev-parse', 'refs/heads/main'), remoteHead)
  assert.equal(git(root, 'rev-parse', 'HEAD'), localHead)
})

test('native pull reviews a fast-forward before applying it and preserves obstructing ignored files', async () => {
  const temporary = await temporaryDirectory()
  const remote = join(temporary, 'remote.git')
  const root = join(temporary, 'repo')
  const other = join(temporary, 'other')
  await mkdir(root)
  git(temporary, 'init', '--quiet', '--bare', remote)
  git(root, 'init', '--quiet', '-b', 'main')
  await setAuthor(root)
  await writeFile(join(root, '.gitignore'), 'build/\n')
  await writeFile(join(root, 'main.typ'), 'base\n')
  git(root, 'add', '--', '.gitignore', 'main.typ')
  git(root, 'commit', '-m', 'base')
  git(root, 'remote', 'add', 'origin', remote)
  git(root, 'push', '--quiet', '--set-upstream', 'origin', 'main')
  git(temporary, 'clone', '--quiet', '--branch', 'main', remote, other)
  await setAuthor(other)
  await writeFile(join(other, 'main.typ'), Buffer.from('\ufeffremote\r\n'))
  await writeFile(join(other, 'notes.typ'), 'incoming\n')
  git(other, 'add', '--', 'main.typ', 'notes.typ')
  git(other, 'commit', '-m', 'remote update')
  git(other, 'push', '--quiet')

  const service = createNodeWorkspaceGitService()
  await service.status(root)
  git(root, 'remote', 'set-url', 'origin', other)
  await assert.rejects(service.preparePull(root), /tracked upstream changed/)
  git(root, 'remote', 'set-url', 'origin', remote)
  await service.status(root)
  const localHead = git(root, 'rev-parse', 'HEAD')
  git(root, 'tag', 'keep-local-tag', localHead)
  git(root, 'config', 'fetch.prune', 'true')
  git(root, 'config', 'fetch.pruneTags', 'true')
  const preview = await service.preparePull(root)
  assert.ok(preview)
  assert.equal(preview.mergeCommit, false)
  assert.deepEqual(preview.changes.map(({ path }) => path), ['main.typ', 'notes.typ'])
  assert.deepEqual(preview.conflicts, [])
  assert.equal(git(root, 'rev-parse', 'HEAD'), localHead)
  assert.equal(git(root, 'rev-parse', 'refs/tags/keep-local-tag'), localHead)
  assert.deepEqual(await readFile(join(root, 'main.typ')), Buffer.from('base\n'))
  const comparison = await service.pullDiff({
    id: preview.id, rootPath: root, path: 'main.typ', side: 'remote'
  })
  assert.equal(comparison.before.text, 'base\n')
  assert.equal(comparison.after.text, '\ufeffremote\r\n')
  const visualSnapshot = await service.pullSnapshot({ id: preview.id, rootPath: root })
  assert.equal(visualSnapshot.repositoryPathPrefix, '')
  assert.equal(visualSnapshot.comparison.before.oid, localHead)
  assert.equal(
    visualSnapshot.comparison.before.entries.find(({ path }) => path === 'main.typ')?.text,
    'base\n'
  )
  assert.equal(
    visualSnapshot.comparison.after.entries.find(({ path }) => path === 'main.typ')?.text,
    '\ufeffremote\r\n'
  )
  assert.equal(
    visualSnapshot.comparison.after.entries.find(({ path }) => path === 'notes.typ')?.text,
    'incoming\n'
  )

  service.dismissPull({ id: preview.id, rootPath: root })
  await assert.rejects(service.pullDiff({
    id: preview.id, rootPath: root, path: 'main.typ', side: 'remote'
  }), /preview expired/)
  await assert.rejects(service.pullSnapshot({
    id: preview.id, rootPath: root
  }), /preview expired/)
  await service.status(root)
  const next = await service.preparePull(root)
  assert.ok(next)
  await service.applyPull({
    id: next.id,
    rootPath: root,
    choices: {},
    author: { name: '', email: '' }
  })
  assert.equal(git(root, 'rev-parse', 'HEAD'), git(remote, 'rev-parse', 'refs/heads/main'))
  assert.deepEqual(await readFile(join(root, 'main.typ')), Buffer.from('\ufeffremote\r\n'))
  assert.equal(git(root, 'status', '--porcelain'), '')

  await mkdir(join(root, 'build'))
  await writeFile(join(root, 'build/cache.typ'), 'keep local ignored bytes\n')
  git(other, 'pull', '--quiet', '--ff-only')
  await mkdir(join(other, 'build'))
  await writeFile(join(other, 'build/cache.typ'), 'remote tracked bytes\n')
  git(other, 'add', '--force', '--', 'build/cache.typ')
  git(other, 'commit', '-m', 'track ignored path')
  git(other, 'push', '--quiet')
  await service.status(root)
  await assert.rejects(service.preparePull(root), /ignored file.*build\/cache\.typ/i)
  assert.equal(await readFile(join(root, 'build/cache.typ'), 'utf8'), 'keep local ignored bytes\n')
})

test('native pull never overwrites a tracked edit hidden by index flags', async () => {
  const temporary = await temporaryDirectory()
  for (const flag of ['--assume-unchanged', '--skip-worktree']) {
    const name = flag.slice(2)
    const remote = join(temporary, `${name}-remote.git`)
    const root = join(temporary, `${name}-repo`)
    const other = join(temporary, `${name}-other`)
    await mkdir(root)
    git(temporary, 'init', '--quiet', '--bare', remote)
    git(root, 'init', '--quiet', '-b', 'main')
    await setAuthor(root)
    await writeFile(join(root, 'main.typ'), 'base\n')
    git(root, 'add', '--', 'main.typ')
    git(root, 'commit', '-m', 'base')
    git(root, 'remote', 'add', 'origin', remote)
    git(root, 'push', '--quiet', '--set-upstream', 'origin', 'main')
    git(temporary, 'clone', '--quiet', '--branch', 'main', remote, other)
    await setAuthor(other)
    await writeFile(join(other, 'main.typ'), 'remote\n')
    git(other, 'commit', '-am', 'remote update')
    git(other, 'push', '--quiet')

    git(root, 'update-index', flag, '--', 'main.typ')
    await writeFile(join(root, 'main.typ'), 'hidden local edit\n')
    assert.equal(git(root, 'status', '--porcelain'), '')
    const localHead = git(root, 'rev-parse', 'HEAD')
    const service = createNodeWorkspaceGitService()
    await service.status(root)
    const preview = await service.preparePull(root)
    assert.ok(preview)

    await assert.rejects(service.applyPull({
      id: preview.id,
      rootPath: root,
      choices: {},
      author: { name: '', email: '' }
    }))
    assert.equal(git(root, 'rev-parse', 'HEAD'), localHead)
    assert.equal(await readFile(join(root, 'main.typ'), 'utf8'), 'hidden local edit\n')
  }
})

test('native pull keeps divergent conflicts outside the worktree until one reviewed result is applied', async () => {
  const temporary = await temporaryDirectory()
  const remote = join(temporary, 'remote.git')
  const root = join(temporary, 'repo')
  const other = join(temporary, 'other')
  const baseText = 'top\nbase conflict\nmiddle one\nmiddle two\nbase tail\nend\n'
  const localText = 'top\nlocal conflict\nmiddle one\nmiddle two\nbase tail\nend\n'
  const remoteText = 'top\nremote conflict\nmiddle one\nmiddle two\nremote tail\nend\n'
  const suggestedText = 'top\nlocal conflict\nmiddle one\nmiddle two\nremote tail\nend\n'
  await mkdir(root)
  git(temporary, 'init', '--quiet', '--bare', remote)
  git(root, 'init', '--quiet', '-b', 'main')
  await setAuthor(root)
  await writeFile(join(root, 'main.typ'), baseText)
  git(root, 'add', '--', 'main.typ')
  git(root, 'commit', '-m', 'base')
  git(root, 'remote', 'add', 'origin', remote)
  git(root, 'push', '--quiet', '--set-upstream', 'origin', 'main')
  git(temporary, 'clone', '--quiet', '--branch', 'main', remote, other)
  await setAuthor(other)

  await writeFile(join(root, 'main.typ'), localText)
  await writeFile(join(root, 'local.typ'), 'keep local\n')
  git(root, 'add', '--', 'main.typ', 'local.typ')
  git(root, 'commit', '-m', 'local update')
  const localHead = git(root, 'rev-parse', 'HEAD')

  await writeFile(join(other, 'main.typ'), remoteText)
  await writeFile(join(other, 'remote.typ'), 'keep remote\n')
  git(other, 'add', '--', 'main.typ', 'remote.typ')
  git(other, 'commit', '-m', 'remote update')
  git(other, 'push', '--quiet')
  const remoteHead = git(remote, 'rev-parse', 'refs/heads/main')

  const service = createNodeWorkspaceGitService()
  await service.status(root)
  const preview = await service.preparePull(root)
  assert.ok(preview)
  assert.equal(preview.mergeCommit, true)
  assert.deepEqual(preview.conflicts.map(({ path, kind }) => ({ path, kind })), [
    { path: 'main.typ', kind: 'content' }
  ])
  assert.deepEqual(preview.changes.map(({ path }) => path), ['remote.typ'])
  assert.equal(git(root, 'rev-parse', 'HEAD'), localHead)
  assert.equal(await readFile(join(root, 'main.typ'), 'utf8'), localText)

  const conflict = await service.pullDiff({
    id: preview.id, rootPath: root, path: 'main.typ', side: 'remote'
  })
  assert.equal(conflict.before.text, localText)
  assert.equal(conflict.after.text, remoteText)
  assert.equal(conflict.suggestion, suggestedText)

  const cancelled = service.applyPull({
    id: preview.id,
    rootPath: root,
    choices: { 'main.typ': 'remote' },
    author: { name: 'Merge Author', email: 'merge@example.invalid' }
  })
  service.cancel()
  await assert.rejects(cancelled, (error) => error?.name === 'AbortError')
  assert.equal(git(root, 'rev-parse', 'HEAD'), localHead)
  assert.equal(await readFile(join(root, 'main.typ'), 'utf8'), localText)

  git(root, 'update-ref', 'refs/remotes/origin/main', localHead)
  await assert.rejects(service.applyPull({
    id: preview.id,
    rootPath: root,
    choices: { 'main.typ': 'remote' },
    author: { name: 'Merge Author', email: 'merge@example.invalid' }
  }), /tracked upstream changed after this preview/)
  git(root, 'update-ref', 'refs/remotes/origin/main', remoteHead)

  await writeFile(join(root, 'main.typ'), 'late external edit\n')
  await assert.rejects(service.applyPull({
    id: preview.id,
    rootPath: root,
    choices: { 'main.typ': 'remote' },
    author: { name: 'Merge Author', email: 'merge@example.invalid' }
  }), /changed after this preview/)
  assert.equal(await readFile(join(root, 'main.typ'), 'utf8'), 'late external edit\n')
  assert.equal(git(root, 'rev-parse', 'HEAD'), localHead)
  await writeFile(join(root, 'main.typ'), localText)

  await assert.rejects(service.applyPull({
    id: preview.id,
    rootPath: root,
    choices: {},
    author: { name: 'Merge Author', email: 'merge@example.invalid' }
  }), /Resolve the conflict in main\.typ/)
  await service.applyPull({
    id: preview.id,
    rootPath: root,
    choices: { 'main.typ': { text: '\ufeffresolved\r\n' } },
    author: { name: 'Merge Author', email: 'merge@example.invalid' }
  })
  const merged = git(root, 'rev-parse', 'HEAD')
  assert.deepEqual(git(root, 'rev-list', '--parents', '-n', '1', merged).split(' '), [merged, localHead, remoteHead])
  assert.deepEqual(await readFile(join(root, 'main.typ')), Buffer.from('\ufeffresolved\r\n'))
  assert.equal(await readFile(join(root, 'local.typ'), 'utf8'), 'keep local\n')
  assert.equal(await readFile(join(root, 'remote.typ'), 'utf8'), 'keep remote\n')
  assert.equal(git(root, 'status', '--porcelain'), '')
})

test('native pull resolves Git binary, delete/modify, file/directory, and rename conflicts as complete groups', async () => {
  const temporary = await temporaryDirectory()
  const remote = join(temporary, 'remote.git')
  const root = join(temporary, 'repo')
  const other = join(temporary, 'other')
  await mkdir(root)
  git(temporary, 'init', '--quiet', '--bare', remote)
  git(root, 'init', '--quiet', '-b', 'main')
  await setAuthor(root)
  await writeFile(join(root, 'delete.typ'), 'base delete\n')
  await writeFile(join(root, 'binary.dat'), Buffer.from([0, 1, 2]))
  await writeFile(join(root, 'rename.typ'), 'rename me\n')
  git(root, 'add', '--', 'delete.typ', 'binary.dat', 'rename.typ')
  git(root, 'commit', '-m', 'base')
  git(root, 'remote', 'add', 'origin', remote)
  git(root, 'push', '--quiet', '--set-upstream', 'origin', 'main')
  git(temporary, 'clone', '--quiet', '--branch', 'main', remote, other)
  await setAuthor(other)

  await writeFile(join(root, 'delete.typ'), 'local edit\n')
  await writeFile(join(root, 'binary.dat'), Buffer.from([0, 3, 2]))
  git(root, 'mv', 'rename.typ', 'local-name.typ')
  await writeFile(join(root, 'node'), 'local file\n')
  git(root, 'add', '--', 'delete.typ', 'binary.dat', 'node')
  git(root, 'commit', '-m', 'local conflicts')

  await rm(join(other, 'delete.typ'))
  await writeFile(join(other, 'binary.dat'), Buffer.from([0, 4, 2]))
  git(other, 'mv', 'rename.typ', 'remote-name.typ')
  await mkdir(join(other, 'node'))
  await writeFile(join(other, 'node/child.typ'), 'remote directory\n')
  git(other, 'add', '--all')
  git(other, 'commit', '-m', 'remote conflicts')
  git(other, 'push', '--quiet')

  const service = createNodeWorkspaceGitService()
  await service.status(root)
  const preview = await service.preparePull(root)
  assert.ok(preview)
  assert.equal(preview.mergeCommit, true)
  const kinds = new Map(preview.conflicts.map((conflict) => [conflict.kind, conflict]))
  assert.equal(kinds.get('binary')?.path, 'binary.dat')
  assert.equal(kinds.get('delete-modify')?.path, 'delete.typ')
  assert.equal(kinds.get('file-directory')?.path, 'node')
  assert.ok(kinds.get('rename'))

  const choices = Object.create(null)
  choices['binary.dat'] = 'remote'
  choices['delete.typ'] = 'local'
  choices.node = 'remote'
  choices[kinds.get('rename').path] = 'local'
  await service.applyPull({
    id: preview.id,
    rootPath: root,
    choices,
    author: { name: 'Merge Author', email: 'merge@example.invalid' }
  })
  assert.deepEqual(await readFile(join(root, 'binary.dat')), Buffer.from([0, 4, 2]))
  assert.equal(await readFile(join(root, 'delete.typ'), 'utf8'), 'local edit\n')
  await assert.rejects(readFile(join(root, 'node')))
  assert.equal(await readFile(join(root, 'node/child.typ'), 'utf8'), 'remote directory\n')
  assert.equal(await readFile(join(root, 'local-name.typ'), 'utf8'), 'rename me\n')
  await assert.rejects(access(join(root, 'remote-name.typ')))
  assert.equal(git(root, 'status', '--porcelain'), '')
})

test('native pull refuses a divergent submodule pointer conflict before presenting a plan', async () => {
  const temporary = await temporaryDirectory()
  const child = join(temporary, 'child')
  const remote = join(temporary, 'remote.git')
  const root = join(temporary, 'repo')
  const other = join(temporary, 'other')
  await mkdir(child)
  await mkdir(root)

  git(child, 'init', '--quiet', '-b', 'main')
  await setAuthor(child)
  await writeFile(join(child, 'nested.typ'), 'base\n')
  git(child, 'add', '--', 'nested.typ')
  git(child, 'commit', '-m', 'child base')
  const childBase = git(child, 'rev-parse', 'HEAD')
  await writeFile(join(child, 'nested.typ'), 'local child\n')
  git(child, 'commit', '-am', 'local child')
  const childLocal = git(child, 'rev-parse', 'HEAD')
  git(child, 'reset', '--hard', '--quiet', childBase)
  await writeFile(join(child, 'nested.typ'), 'remote child\n')
  git(child, 'commit', '-am', 'remote child')
  const childRemote = git(child, 'rev-parse', 'HEAD')

  git(temporary, 'init', '--quiet', '--bare', remote)
  git(root, 'init', '--quiet', '-b', 'main')
  await setAuthor(root)
  execFileSync('git', ['-C', root, '-c', 'protocol.file.allow=always', 'submodule', 'add', child, 'sub'], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']
  })
  git(join(root, 'sub'), 'checkout', '--quiet', childBase)
  git(root, 'add', '--', '.gitmodules', 'sub')
  git(root, 'commit', '-m', 'parent base')
  git(root, 'remote', 'add', 'origin', remote)
  git(root, 'push', '--quiet', '--set-upstream', 'origin', 'main')
  git(temporary, 'clone', '--quiet', '--branch', 'main', remote, other)
  await setAuthor(other)
  execFileSync('git', ['-C', other, '-c', 'protocol.file.allow=always', 'submodule', 'update', '--init'], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']
  })

  git(join(root, 'sub'), 'checkout', '--quiet', childLocal)
  git(root, 'add', '--', 'sub')
  git(root, 'commit', '-m', 'local submodule pointer')
  git(join(other, 'sub'), 'fetch', '--quiet', child)
  git(join(other, 'sub'), 'checkout', '--quiet', childRemote)
  git(other, 'add', '--', 'sub')
  git(other, 'commit', '-m', 'remote submodule pointer')
  git(other, 'push', '--quiet')

  const service = createNodeWorkspaceGitService()
  await service.status(root)
  await assert.rejects(service.preparePull(root), /changed submodule is not supported yet: sub/i)
  assert.equal(git(root, 'rev-parse', 'HEAD:sub'), childLocal)
  assert.equal(git(root, 'status', '--porcelain'), '')
})

test('native pull refuses to invent one base for a criss-cross merge graph', async () => {
  const temporary = await temporaryDirectory()
  const remote = join(temporary, 'remote.git')
  const root = join(temporary, 'repo')
  await mkdir(root)
  git(temporary, 'init', '--quiet', '--bare', remote)
  git(root, 'init', '--quiet', '-b', 'main')
  await setAuthor(root)
  await writeFile(join(root, 'main.typ'), 'base\n')
  git(root, 'add', '--', 'main.typ')
  git(root, 'commit', '-m', 'base')
  const base = git(root, 'rev-parse', 'HEAD')

  await writeFile(join(root, 'main.typ'), 'left\n')
  git(root, 'commit', '-am', 'left')
  const left = git(root, 'rev-parse', 'HEAD')
  const leftTree = git(root, 'rev-parse', 'HEAD^{tree}')
  git(root, 'switch', '--quiet', '-c', 'right-side', base)
  await writeFile(join(root, 'main.typ'), 'right\n')
  git(root, 'commit', '-am', 'right')
  const right = git(root, 'rev-parse', 'HEAD')
  const rightTree = git(root, 'rev-parse', 'HEAD^{tree}')
  const localMerge = git(root, 'commit-tree', leftTree, '-p', left, '-p', right, '-m', 'local merge')
  const remoteMerge = git(root, 'commit-tree', rightTree, '-p', right, '-p', left, '-m', 'remote merge')
  git(root, 'switch', '--quiet', 'main')
  git(root, 'reset', '--hard', '--quiet', localMerge)
  git(root, 'remote', 'add', 'origin', remote)
  git(root, 'push', '--quiet', 'origin', `${remoteMerge}:refs/heads/main`)
  git(root, 'fetch', '--quiet', 'origin', 'main')
  git(root, 'branch', '--set-upstream-to=origin/main', 'main')
  assert.equal(git(root, 'merge-base', '--all', localMerge, remoteMerge).split('\n').length, 2)

  const service = createNodeWorkspaceGitService()
  await service.status(root)
  await assert.rejects(service.preparePull(root), /multiple merge bases/i)
  assert.equal(git(root, 'rev-parse', 'HEAD'), localMerge)
  assert.equal(await readFile(join(root, 'main.typ'), 'utf8'), 'left\n')
})

test('local branches paginate and only switch or create from a clean committed snapshot', async () => {
  const root = await temporaryDirectory()
  const service = createNodeWorkspaceGitService()
  await writeFile(join(root, 'main.typ'), 'base\n')
  await service.initialize(root)
  await setAuthor(root)
  let status = await service.status(root)
  await service.stage({ rootPath: root, revision: status.revision, changes: status.unstaged })
  status = await service.status(root)
  await service.commit({ rootPath: root, revision: status.revision, message: 'base', author: { name: 'T', email: 't@example.invalid' } })

  status = await service.status(root)
  await service.createBranch({ rootPath: root, name: 'feature/new' })
  assert.equal((await service.status(root)).branch, 'feature/new')
  for (let index = 0; index < 26; index++) git(root, 'branch', `pagination/${index}`)
  const firstPage = await service.branches(root, 1)
  const secondPage = await service.branches(root, 2)
  assert.equal(firstPage.names.length, 25)
  assert.equal(firstPage.more, true)
  assert.equal(secondPage.names.length, 3)
  await service.openBranch(root, status.branch)
  assert.equal((await service.status(root)).branch, status.branch)

  status = await service.status(root)
  await service.branches(root, 1)
  await writeFile(join(root, 'main.typ'), 'dirty\n')
  await assert.rejects(service.openBranch(root, 'feature/new'), /Commit your changes/)
  status = await service.status(root)
  const branches = await service.branches(root, 1)
  assert.ok(branches.names.includes('feature/new'))
  await assert.rejects(service.openBranch(root, 'feature/new'), /Commit your changes/)
  await assert.rejects(service.createBranch({ rootPath: root, name: 'dirty-branch' }), /Commit your changes/)
  assert.equal(git(root, 'branch', '--show-current'), status.branch)

  await writeFile(join(root, 'main.typ'), 'base\n')
  status = await service.status(root)
  const branchName = status.branch
  const branchHead = git(root, 'rev-parse', branchName)
  git(root, 'switch', '--detach', branchHead)
  await writeFile(join(root, 'main.typ'), 'detached edit\n')
  status = await service.status(root)
  await service.stage({ rootPath: root, revision: status.revision, changes: status.unstaged })
  status = await service.status(root)
  await service.commit({ rootPath: root, revision: status.revision, message: 'detached commit', author: { name: 'T', email: 't@example.invalid' } })
  assert.equal((await service.status(root)).branch, null)
  assert.equal(git(root, 'rev-parse', branchName), branchHead)
  assert.notEqual(git(root, 'rev-parse', 'HEAD'), branchHead)
})

test('existing merge conflicts are reported without changing the real index', async () => {
  const root = await temporaryDirectory()
  const service = createNodeWorkspaceGitService()
  await writeFile(join(root, 'main.typ'), 'base\n')
  await service.initialize(root)
  await setAuthor(root)
  let status = await service.status(root)
  await service.stage({ rootPath: root, revision: status.revision, changes: status.unstaged })
  status = await service.status(root)
  await service.commit({ rootPath: root, revision: status.revision, message: 'base', author: { name: 'T', email: 't@example.invalid' } })
  const baseBranch = git(root, 'branch', '--show-current')
  git(root, 'switch', '-c', 'side')
  await writeFile(join(root, 'main.typ'), 'side\n')
  git(root, 'commit', '-am', 'side')
  git(root, 'switch', baseBranch)
  await writeFile(join(root, 'main.typ'), 'main\n')
  git(root, 'commit', '-am', 'main')
  const merge = gitMayFail(root, 'merge', 'side')
  assert.notEqual(merge.status, 0)
  assert.match(merge.stdout + merge.stderr, /CONFLICT|conflict/)
  const unmergedBefore = gitBytes(root, 'ls-files', '-u', '-z')
  await assert.rejects(service.status(root), /Resolve existing Git conflicts/)
  await assert.rejects(service.stage({ rootPath: root, revision: 0, changes: [] }), /Resolve existing Git conflicts/)
  assert.deepEqual(gitBytes(root, 'ls-files', '-u', '-z'), unmergedBefore)
})

test('tracked submodules report child HEAD and reject dirty child staging without altering parent index', async () => {
  const root = await temporaryDirectory()
  const service = createNodeWorkspaceGitService()
  const child = join(root, 'child-source')
  const parent = join(root, 'parent')
  await mkdir(child)
  await mkdir(parent)
  await writeFile(join(child, 'nested.typ'), 'base\n')
  git(child, 'init', '--quiet')
  await setAuthor(child)
  git(child, 'add', '--', 'nested.typ')
  git(child, 'commit', '-m', 'child base')
  git(parent, 'init', '--quiet')
  await setAuthor(parent)
  execFileSync('git', ['-C', parent, '-c', 'protocol.file.allow=always', 'submodule', 'add', child, 'sub'], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']
  })
  git(parent, 'add', '--', '.gitmodules', 'sub')
  git(parent, 'commit', '-m', 'add submodule')

  const baseOid = git(child, 'rev-parse', 'HEAD')
  let status = await service.status(parent)
  assert.equal(status.unstaged.length, 0)
  await writeFile(join(parent, 'sub', 'nested.typ'), 'dirty child\n')
  status = await service.status(parent)
  const dirtyLink = status.unstaged.find(({ path }) => path === 'sub')
  assert.ok(dirtyLink, 'dirty child is visible as a modified gitlink, not a deletion')
  assert.equal(dirtyLink.before, baseOid)
  assert.equal(dirtyLink.after, baseOid)
  const indexBefore = gitBytes(parent, 'ls-files', '-s', '-z', '--', 'sub')
  await assert.rejects(
    service.stage({ rootPath: parent, revision: status.revision, changes: [dirtyLink] }),
    /submodule’s local changes/
  )
  assert.deepEqual(gitBytes(parent, 'ls-files', '-s', '-z', '--', 'sub'), indexBefore)

  git(parent, 'submodule', 'update', '--checkout', '--', 'sub')
  await writeFile(join(parent, 'sub', 'nested.typ'), 'new child commit\n')
  git(join(parent, 'sub'), 'add', '--', 'nested.typ')
  git(join(parent, 'sub'), 'commit', '-m', 'child update')
  const nextOid = git(join(parent, 'sub'), 'rev-parse', 'HEAD')
  status = await service.status(parent)
  const pointerUpdate = status.unstaged.find(({ path }) => path === 'sub')
  assert.ok(pointerUpdate)
  assert.equal(pointerUpdate.after, nextOid)
  await service.stage({ rootPath: parent, revision: status.revision, changes: [pointerUpdate] })
  const parentIndexAfterStage = gitBytes(parent, 'ls-files', '-s', '-z', '--', 'sub')
  assert.match(parentIndexAfterStage.toString('utf8'), /160000 /)
  assert.match(parentIndexAfterStage.toString('utf8'), new RegExp(nextOid))
  status = await service.status(parent)
  await service.unstage({ rootPath: parent, revision: status.revision, paths: ['sub'] })
  assert.deepEqual(gitBytes(parent, 'ls-files', '-s', '-z', '--', 'sub'), indexBefore)
  assert.equal(git(join(parent, 'sub'), 'rev-parse', 'HEAD'), nextOid)
})

test('prepared ref transactions abort safely if snapshot validation fails', async () => {
  const root = await temporaryDirectory()
  const service = createNodeWorkspaceGitService()
  await writeFile(join(root, 'main.typ'), 'base\n')
  await service.initialize(root)
  await setAuthor(root)
  let status = await service.status(root)
  await service.stage({ rootPath: root, revision: status.revision, changes: status.unstaged })
  status = await service.status(root)
  await service.commit({ rootPath: root, revision: status.revision, message: 'base', author: { name: 'T', email: 't@example.invalid' } })

  const before = git(root, 'rev-parse', 'HEAD')
  const ref = git(root, 'symbolic-ref', 'HEAD')
  const trackingRef = 'refs/remotes/origin/main'
  git(root, 'update-ref', trackingRef, before)
  const tree = git(root, 'rev-parse', 'HEAD^{tree}')
  const candidate = git(root, 'commit-tree', tree, '-p', before, '-m', 'candidate')
  const gitPath = (name) => {
    const path = git(root, 'rev-parse', '--git-path', name)
    return isAbsolute(path) ? path : resolve(root, path)
  }
  const headPath = gitPath('HEAD')
  const refPath = gitPath(ref)
  const trackingPath = gitPath(trackingRef)
  const exists = async (path) => { try { await access(path); return true } catch { return false } }

  await assert.rejects(runPreparedGitTransaction(
    root,
    ['update-ref', '--stdin'],
    `start\nupdate ${ref} ${candidate} ${before}\nverify ${trackingRef} ${before}\n`,
    async () => {
      assert.equal(await exists(`${headPath}.lock`), true)
      assert.equal(await exists(`${refPath}.lock`), true)
      assert.equal(await exists(`${trackingPath}.lock`), true)
      const switched = gitMayFail(root, 'switch', '-c', 'racing-branch')
      assert.notEqual(switched.status, 0)
      assert.notEqual(gitMayFail(root, 'update-ref', trackingRef, candidate, before).status, 0)
      throw new Error('reject prepared reference update')
    }
  ), /reject prepared reference update/)

  assert.equal(git(root, 'rev-parse', 'HEAD'), before)
  assert.equal(git(root, 'symbolic-ref', 'HEAD'), ref)
  assert.equal(git(root, 'rev-parse', trackingRef), before)
  assert.equal(await exists(`${headPath}.lock`), false)
  assert.equal(await exists(`${refPath}.lock`), false)
  assert.equal(await exists(`${trackingPath}.lock`), false)
  assert.equal(git(root, 'status', '--porcelain'), '')
})
