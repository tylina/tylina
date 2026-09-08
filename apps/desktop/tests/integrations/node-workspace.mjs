import assert from 'node:assert/strict'
import { chmod, mkdir, mkdtemp, readFile, realpath, rename, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const require = createRequire(join(root, 'package.json'))
const temporary = await mkdtemp(join(root, '.benchmarks/node-workspace-'))
after(() => rm(temporary, { recursive: true, force: true }))
await require('esbuild').build({ entryPoints: [join(root, 'packages/node-runtime/src/workspace/index.ts')],
  outfile: join(temporary, 'workspace.cjs'), bundle: true, platform: 'node', format: 'cjs', target: 'node22' })
const { createNodeWorkspacePool } = require(join(temporary, 'workspace.cjs'))

async function setup(t) {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'tylina-project-')))
  const pool = createNodeWorkspacePool()
  t.after(async () => { await pool.dispose(); await rm(directory, { recursive: true, force: true }) })
  return { directory, pool, store: await pool.get(directory) }
}

test('standalone workspace snapshots preserve native permissions across directory moves and restoration', { skip: process.platform === 'win32' }, async t => {
  const { directory, store } = await setup(t)
  await mkdir(join(directory, 'old'))
  await chmod(join(directory, 'old'), 0o770)
  await writeFile(join(directory, 'old/run.sh'), '#!/bin/sh\ntrue\n')
  await chmod(join(directory, 'old/run.sh'), 0o750)
  await writeFile(join(directory, 'old/data.bin'), Buffer.from([0, 255]))
  await chmod(join(directory, 'old/data.bin'), 0o600)
  const before = await store.read()
  assert.deepEqual(before.workspace.entryModes, { old: 0o770, 'old/run.sh': 0o750, 'old/data.bin': 0o600 })
  const moved = { ...before.workspace, folders: ['new'], files: { 'new/run.sh': before.workspace.files['old/run.sh'] },
    resources: { 'new/data.bin': before.workspace.resources['old/data.bin'] },
    entryModes: { new: 0o770, 'new/run.sh': 0o750, 'new/data.bin': 0o600 } }
  await store.save(moved, before.revision)
  assert.equal((await stat(join(directory, 'new'))).mode & 0o777, 0o770)
  assert.equal((await stat(join(directory, 'new/run.sh'))).mode & 0o777, 0o750)
  assert.equal((await stat(join(directory, 'new/data.bin'))).mode & 0o777, 0o600)
  const after = await store.read()
  await store.save(before.workspace, after.revision)
  assert.equal((await stat(join(directory, 'old'))).mode & 0o777, 0o770)
  assert.equal((await stat(join(directory, 'old/run.sh'))).mode & 0o777, 0o750)
  assert.equal((await stat(join(directory, 'old/data.bin'))).mode & 0o777, 0o600)
  assert.equal(await readFile(join(directory, 'old/run.sh'), 'utf8'), '#!/bin/sh\ntrue\n')
})

test('native project snapshots preserve exact source/resources and keep main selection explicit', async (t) => {
  const { directory, store } = await setup(t)
  for (const folder of ['.git', 'node_modules', 'empty', 'images']) await mkdir(join(directory, folder))
  await writeFile(join(directory, '.git', 'config'), 'private git configuration')
  await writeFile(join(directory, 'node_modules', 'index.js'), 'dependency')
  await writeFile(join(directory, 'main.typ'), '\uFEFF= 标题\r\n\r\nText\r\n', { mode: 0o755 })
  await writeFile(join(directory, 'images', 'pixel.png'), Buffer.from([137, 80, 78, 71, 0, 255]))
  const first = await store.read()
  assert.equal(first.workspace.mainFile, null)
  assert.equal(first.workspace.files['main.typ'], '\uFEFF= 标题\r\n\r\nText\r\n')
  assert.deepEqual(first.workspace.folders, ['empty', 'images'])
  assert.equal(Object.keys(first.workspace.resources).length, 1)
  const selected = await store.read({ mainFile: 'main.typ' })
  assert.equal(selected.revision, first.revision, 'navigation is not project metadata')
  assert.equal(selected.workspace.mainFile, 'main.typ')
  selected.workspace.resources['images/pixel.png'][0] = 0
  assert.equal((await store.read()).workspace.resources['images/pixel.png'][0], 137, 'readers cannot mutate cached bytes')
  selected.workspace.files['main.typ'] += '\r\nChanged'
  const saved = await store.save(selected.workspace, first.revision)
  assert.notEqual(saved.revision, first.revision)
  assert.equal(await readFile(join(directory, 'main.typ'), 'utf8'), selected.workspace.files['main.typ'])
  assert.equal((await stat(join(directory, 'main.typ'))).mode & 0o777, 0o755)
  assert.equal(await readFile(join(directory, '.git', 'config'), 'utf8'), 'private git configuration')
})

test('sessions sharing a directory serialize saves, reject stale snapshots and recover lost acknowledgements', async (t) => {
  const { directory, pool, store } = await setup(t)
  await writeFile(join(directory, 'main.typ'), 'Initial')
  const sibling = await pool.get(join(directory, '.'))
  assert.equal(sibling, store)
  const first = await store.read(), second = await sibling.read()
  first.workspace.files['main.typ'] = 'First editor'
  second.workspace.files['main.typ'] = 'Second editor'
  const outcomes = await Promise.allSettled([
    store.save(first.workspace, first.revision), sibling.save(second.workspace, second.revision)
  ])
  assert.equal(outcomes[0].status, 'fulfilled')
  assert.equal(outcomes[1].status, 'rejected')
  assert.match(outcomes[1].reason.message, /changed on disk/)
  assert.equal(await readFile(join(directory, 'main.typ'), 'utf8'), 'First editor')
  assert.deepEqual(await store.save(first.workspace, first.revision), outcomes[0].value)
  await writeFile(join(directory, 'main.typ'), 'External agent')
  await assert.rejects(store.save(second.workspace, outcomes[0].value.revision), /changed on disk/)
  assert.equal((await store.read()).workspace.files['main.typ'], 'External agent')
})

test('project transactions create, rename and remove text, resources and empty folders', async (t) => {
  const { directory, store } = await setup(t)
  const first = await store.read()
  const source = { name: 'Project', mainFile: 'notes/main.typ', files: { 'notes/main.typ': '= A' },
    resources: { 'notes/figure.png': new Uint8Array([0, 1, 2]) }, folders: ['notes', 'empty'] }
  const initial = await store.save(source, first.revision)
  const moved = { name: 'Project', mainFile: 'paper.typ', files: { 'paper.typ': '= A' }, resources: {}, folders: ['final'] }
  const next = await store.save(moved, initial.revision)
  const actual = await store.read({ mainFile: 'paper.typ' })
  assert.equal(actual.revision, next.revision)
  assert.deepEqual(actual.workspace.files, { 'paper.typ': '= A' })
  assert.deepEqual(actual.workspace.folders, ['final'])
  await assert.rejects(stat(join(directory, 'notes')), { code: 'ENOENT' })
  await assert.rejects(stat(join(directory, 'empty')), { code: 'ENOENT' })
})

test('a failed later write rolls back prior published bytes without claiming a successful save', async (t) => {
  if (process.platform === 'win32' || process.getuid?.() === 0) { t.skip('requires Unix directory permissions'); return }
  const { directory, store } = await setup(t)
  await mkdir(join(directory, 'locked'))
  await writeFile(join(directory, 'a.typ'), 'Before A')
  await writeFile(join(directory, 'locked', 'b.typ'), 'Before B')
  const first = await store.read()
  first.workspace.files['a.typ'] = 'After A'
  first.workspace.files['locked/b.typ'] = 'After B'
  await chmod(join(directory, 'locked'), 0o555)
  try {
    await assert.rejects(store.save(first.workspace, first.revision), { code: 'EACCES' })
    assert.equal(await readFile(join(directory, 'a.typ'), 'utf8'), 'Before A')
    assert.equal(await readFile(join(directory, 'locked', 'b.typ'), 'utf8'), 'Before B')
    assert.equal((await store.read()).revision, first.revision)
  } finally { await chmod(join(directory, 'locked'), 0o755) }
})

test('project paths reject traversal, symlinks, metadata writes and root replacement', async (t) => {
  const { directory, store } = await setup(t)
  await writeFile(join(directory, 'main.typ'), 'Unchanged')
  const first = await store.read()
  for (const path of ['../escape.typ', '/outside.typ', 'a/../escape.typ', 'a\\escape.typ', '.git/config', 'node_modules/a.typ']) {
    const workspace = structuredClone(first.workspace)
    workspace.files[path] = 'Unsafe'
    await assert.rejects(async () => store.save(workspace, first.revision), /canonical path/)
  }
  await symlink(join(directory, 'main.typ'), join(directory, 'linked.typ'))
  await assert.rejects(store.read(), /Unsupported project entry/)
  await rm(join(directory, 'linked.typ'))
  await rename(join(directory, 'main.typ'), join(directory, 'moved.typ'))
  await symlink(join(directory, 'moved.typ'), join(directory, 'main.typ'))
  first.workspace.files['main.typ'] = 'Do not follow'
  await assert.rejects(store.save(first.workspace, first.revision), /Unsupported project entry/)
  assert.equal(await readFile(join(directory, 'moved.typ'), 'utf8'), 'Unchanged')
  const movedRoot = `${directory}-moved`
  t.after(() => rm(movedRoot, { recursive: true, force: true }))
  await rename(directory, movedRoot)
  await mkdir(directory)
  await assert.rejects(store.read(), /project directory changed/)
  await store.dispose()
  await assert.rejects(store.read(), /closed/)
})

test('abort before publication preserves source and the acknowledged baseline', async (t) => {
  const { directory, store } = await setup(t)
  await writeFile(join(directory, 'main.typ'), 'Before')
  const first = await store.read()
  first.workspace.files['main.typ'] = 'After'
  const abort = new AbortController(); abort.abort(new Error('User cancelled'))
  await assert.rejects(store.save(first.workspace, first.revision, abort.signal), /User cancelled/)
  assert.equal((await store.read()).revision, first.revision)
})
