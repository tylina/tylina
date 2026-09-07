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
test('external changes reject stale writes; explicit index removals delete only the requested files', async (t) => {
  const { directory, store } = await setup(t)
  const first = await store.read({ mainFile: 'main.typ' })
  await writeFile(join(directory, 'main.typ'), 'External')
  first.workspace.files['main.typ'] = 'Stale'
  await assert.rejects(store.save(first.workspace, first.revision), { name: 'WorkspaceVersionConflict' })
  assert.equal(await readFile(join(directory, 'main.typ'), 'utf8'), 'External')
  const current = await store.read({ mainFile: 'main.typ' })
  current.workspace.filePaths = current.workspace.filePaths.filter((path) => path !== 'part.typ')
  await store.save(current.workspace, current.revision)
  await assert.rejects(readFile(join(directory, 'part.typ')), { code: 'ENOENT' })
  assert.equal(await readFile(join(directory, 'main.typ'), 'utf8'), 'External')
})
test('an index-only rename cannot delete the source before its bytes have been read', async (t) => {
  const { directory, store } = await setup(t)
  const current = await store.read({ mainFile: 'main.typ' })
  current.workspace.filePaths = current.workspace.filePaths.map((path) => path === 'part.typ' ? 'renamed.typ' : path)
  await assert.rejects(store.save(current.workspace, current.revision), /Read the file contents/)
  assert.equal(await readFile(join(directory, 'part.typ'), 'utf8'), '\uFEFF= 内容\r\n')
  await assert.rejects(readFile(join(directory, 'renamed.typ')), { code: 'ENOENT' })
})
