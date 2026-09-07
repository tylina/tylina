import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, readFile, rm, symlink, truncate, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'
const root = fileURLToPath(new URL('../../../../', import.meta.url))
const require = createRequire(join(root, 'package.json'))
const temporary = await mkdtemp(join(root, '.benchmarks/lazy-workspace-'))
after(() => rm(temporary, { recursive: true, force: true }))
await require('esbuild').build({ entryPoints: [join(root, 'packages/node-runtime/src/workspace/index.ts')],
  outfile: join(temporary, 'workspace.cjs'), bundle: true, platform: 'node', format: 'cjs', target: 'node22' })
const { createNodeWorkspacePool, createNodeWorkspaceFileSystem } = require(join(temporary, 'workspace.cjs'))
async function setup(t) {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'tylina-lazy-')))
  const pool = createNodeWorkspacePool({ lazy: true })
  const fs = createNodeWorkspaceFileSystem(directory), reads = []
  const reader = fs.readFile.bind(fs)
  fs.readFile = async (...args) => { reads.push(args[0]); return reader(...args) }
  const store = await pool.get(directory, fs)
  t.after(async () => { await pool.dispose(); await rm(directory, { recursive: true, force: true }) })
  await writeFile(join(directory, 'main.typ'), '#include "part.typ"')
  await writeFile(join(directory, 'part.typ'), '\uFEFF= 内容\r\n')
  return { directory, store, reads }
}
test('opening a large project indexes metadata, skips symlinks and reads only the chosen main and requested dependencies', async (t) => {
  const { directory, store, reads } = await setup(t)
  await writeFile(join(directory, 'unrelated.bin'), '')
  await truncate(join(directory, 'unrelated.bin'), 256 * 1024 * 1024)
  await mkdir(join(directory, '.agents'))
  await symlink(tmpdir(), join(directory, '.agents', 'skills'))
  const first = await store.read({ mainFile: 'main.typ' })
  assert.deepEqual(reads, ['main.typ'])
  assert.deepEqual(Object.keys(first.workspace.files), ['main.typ'])
  assert.deepEqual(first.workspace.filePaths, ['main.typ', 'part.typ', 'unrelated.bin'])
  const part = await store.readFile('part.typ')
  assert.equal(Buffer.from(part.bytes).toString('utf8'), '\uFEFF= 内容\r\n')
  assert.equal((await store.read({ mainFile: 'main.typ' })).revision, first.revision, 'materialization does not change disk identity')
  const desired = structuredClone(first.workspace)
  desired.files['main.typ'] += '\nEdited'
  const saved = await store.save(desired, first.revision)
  assert.notEqual(saved.revision, first.revision)
  assert.equal(await readFile(join(directory, 'part.typ'), 'utf8'), '\uFEFF= 内容\r\n', 'late dependency reads are not deletions')
  assert.ok(!reads.includes('unrelated.bin'))
  await assert.rejects(store.readFile('.agents/skills/outside.txt'), /Unsupported project entry/)
})
test('external changes reject stale writes; explicit removals delete only the requested files', async (t) => {
  const { directory, store } = await setup(t)
  const first = await store.read({ mainFile: 'main.typ' })
  await writeFile(join(directory, 'main.typ'), 'External')
  first.workspace.files['main.typ'] = 'Stale'
  await assert.rejects(store.save(first.workspace, first.revision), { name: 'WorkspaceVersionConflict' })
  assert.equal(await readFile(join(directory, 'main.typ'), 'utf8'), 'External')
  const current = await store.read({ mainFile: 'main.typ' })
  current.workspace.filePaths = current.workspace.filePaths.filter((path) => path !== 'part.typ')
  await store.save(current.workspace, current.revision, undefined, { removedFiles: ['part.typ'], removedFolders: [] })
  await assert.rejects(readFile(join(directory, 'part.typ')), { code: 'ENOENT' })
  assert.equal(await readFile(join(directory, 'main.typ'), 'utf8'), 'External')
})

test('missing entries in a partial index never authorize file or directory deletion', async (t) => {
  const { directory, store } = await setup(t)
  await mkdir(join(directory, 'unopened'))
  const current = await store.read({ mainFile: 'main.typ' })
  current.workspace.filePaths = ['main.typ']
  current.workspace.folders = []
  current.workspace.files['main.typ'] = 'Edited without enumerating every directory'
  await store.save(current.workspace, current.revision)
  assert.equal(await readFile(join(directory, 'part.typ'), 'utf8'), '\uFEFF= 内容\r\n')
  assert.equal((await createNodeWorkspaceFileSystem(directory).stat('unopened')).kind, 'directory')
})

test('opening, refreshing and saving enumerate only the root and explicitly opened directories', async (t) => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'tylina-directory-index-')))
  const pool = createNodeWorkspacePool({ lazy: true })
  t.after(async () => { await pool.dispose(); await rm(directory, { recursive: true, force: true }) })
  await mkdir(join(directory, 'chapters'))
  await mkdir(join(directory, 'archive'))
  await mkdir(join(directory, '.git'))
  await writeFile(join(directory, 'main.typ'), 'Main')
  await writeFile(join(directory, 'chapters', 'part.typ'), 'Part')
  const fs = createNodeWorkspaceFileSystem(directory), listings = []
  const list = fs.readDirectory.bind(fs)
  fs.readDirectory = async (path, signal) => {
    listings.push(path)
    assert.ok(path === '' || path === 'chapters', 'unopened and internal directories must not be traversed')
    return list(path, signal)
  }
  const store = await pool.get(directory, fs)
  const first = await store.read({ mainFile: 'main.typ' })
  assert.deepEqual(listings, [''])
  assert.deepEqual(first.workspace.filePaths, ['main.typ'])
  assert.deepEqual(first.workspace.folders, ['archive', 'chapters'])
  assert.deepEqual((await store.readDirectory('chapters')).map((entry) => entry.name), ['part.typ'])
  assert.deepEqual(listings, ['', 'chapters'])
  assert.equal((await store.read({ mainFile: 'main.typ' })).revision, first.revision, 'metadata discovery is not a disk edit')
  first.workspace.files['main.typ'] = 'Edited while directory discovery completes'
  await store.save(first.workspace, first.revision)
  assert.equal(await readFile(join(directory, 'chapters', 'part.typ'), 'utf8'), 'Part')
  assert.ok(listings.every((path) => path === '' || path === 'chapters'))
})
test('an index-only rename cannot delete the source before its bytes have been read', async (t) => {
  const { directory, store } = await setup(t)
  const current = await store.read({ mainFile: 'main.typ' })
  current.workspace.filePaths = current.workspace.filePaths.map((path) => path === 'part.typ' ? 'renamed.typ' : path)
  await assert.rejects(store.save(current.workspace, current.revision), /Read the file contents/)
  assert.equal(await readFile(join(directory, 'part.typ'), 'utf8'), '\uFEFF= 内容\r\n')
  await assert.rejects(readFile(join(directory, 'renamed.typ')), { code: 'ENOENT' })
})

test('saving into an unlisted directory retains the written file as the next save baseline', async (t) => {
  const { directory, store } = await setup(t)
  const initial = await store.read({ mainFile: 'main.typ' })
  const desired = structuredClone(initial.workspace)
  desired.folders.push('output', 'output/empty')
  desired.filePaths.push('output/export.txt')
  desired.files['output/export.txt'] = 'First export'
  const first = await store.save(desired, initial.revision)
  const refreshed = await store.read({ mainFile: 'main.typ' })
  assert.equal(refreshed.workspace.files['output/export.txt'], 'First export')
  assert.equal(refreshed.revision, first.revision)
  assert.ok(refreshed.workspace.folders.includes('output/empty'))
  desired.files['output/export.txt'] = 'Second export'
  await store.save(desired, first.revision)
  assert.equal(await readFile(join(directory, 'output/export.txt'), 'utf8'), 'Second export')
})

test('an exact file read does not enumerate the workspace or any sibling directory', async (t) => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'tylina-exact-read-')))
  const pool = createNodeWorkspacePool({ lazy: true })
  t.after(async () => { await pool.dispose(); await rm(directory, { recursive: true, force: true }) })
  await mkdir(join(directory, 'chapters'))
  await writeFile(join(directory, 'chapters', 'part.typ'), 'Requested dependency')
  const fs = createNodeWorkspaceFileSystem(directory)
  fs.readDirectory = async () => { throw new Error('An exact read must not scan directories') }
  const store = await pool.get(directory, fs)
  assert.equal(Buffer.from((await store.readFile('chapters/part.typ')).bytes).toString(), 'Requested dependency')
  assert.equal(await store.readFile('chapters/missing.typ'), null)
})

test('the materialized file budget is checked before asking the provider for more bytes', async (t) => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'tylina-read-budget-')))
  const pool = createNodeWorkspacePool({ lazy: true })
  t.after(async () => { await pool.dispose(); await rm(directory, { recursive: true, force: true }) })
  let reads = 0
  const store = await pool.get(directory, {
    async stat() { return { kind: 'file', version: 'one', size: 1 } },
    async readDirectory() { throw new Error('Exact reads must not enumerate the project') },
    async readFile() { reads++; return { bytes: new Uint8Array([42]), version: 'one' } }
  })
  for (let index = 0; index < 4096; index++) await store.readFile(`dependency-${index}.bin`)
  await assert.rejects(store.readFile('over-budget.bin'), /memory limit/)
  assert.equal(reads, 4096, 'do not allocate and transfer bytes which cannot be admitted')
  assert.equal((await store.readFile('dependency-0.bin')).bytes[0], 42, 'already admitted bytes remain usable')
  assert.equal(reads, 4096)
})

test('workspace leases retain a shared owner and release its working set after the final view closes', async (t) => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'tylina-workspace-lease-')))
  await writeFile(join(directory, 'main.typ'), 'One workspace')
  const pool = createNodeWorkspacePool({ lazy: true })
  t.after(async () => { await pool.dispose(); await rm(directory, { recursive: true, force: true }) })
  const first = await pool.acquire(directory)
  const second = await pool.acquire(directory)
  assert.equal(first.store, second.store)
  const snapshot = await first.store.read({ mainFile: 'main.typ' })
  await first.release()
  assert.equal((await second.store.read({ mainFile: 'main.typ' })).revision, snapshot.revision)
  await second.release()
  await assert.rejects(second.store.read(), /closed/)
  const reopened = await pool.acquire(directory)
  assert.notEqual(reopened.store, second.store)
  assert.equal((await reopened.store.read({ mainFile: 'main.typ' })).workspace.files['main.typ'], 'One workspace')
  await reopened.release()
  await reopened.release()
})

test('reacquiring a closing workspace waits for admitted work to settle', async (t) => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'tylina-closing-workspace-')))
  const pool = createNodeWorkspacePool({ lazy: true })
  t.after(async () => { await pool.dispose(); await rm(directory, { recursive: true, force: true }) })
  let start, finish, settled = false
  const started = new Promise((resolve) => { start = resolve })
  const gate = new Promise((resolve) => { finish = resolve })
  const fs = {
    async stat() { return { kind: 'file', version: 'one', size: 1 } },
    async readDirectory() { return [] },
    async readFile() { start(); await gate; settled = true; return { bytes: new Uint8Array([42]), version: 'one' } }
  }
  const first = await pool.acquire(directory, fs)
  const read = first.store.readFile('main.typ')
  await started
  const closing = first.release()
  const acquiring = pool.acquire(directory, fs).then((lease) => {
    assert.ok(settled, 'a new owner must not overtake the previous admitted operation')
    return lease
  })
  finish()
  await read; await closing
  const next = await acquiring
  assert.notEqual(next.store, first.store)
  await next.release()
})
