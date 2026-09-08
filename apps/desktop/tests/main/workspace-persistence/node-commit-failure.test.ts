import { chmod, mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, expect, test, vi } from 'vitest'
import { commitProjectSnapshot } from '../../../../../packages/node-runtime/src/workspace/commit'
import * as snapshot from '../../../../../packages/node-runtime/src/workspace/snapshot'

const directories: string[] = []
afterEach(async () => {
  vi.restoreAllMocks()
  await Promise.all(directories.splice(0).map(path => rm(path, { recursive: true, force: true })))
})

test('a concurrent child prevents directory removal and guarded rollback restores only owned files', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tylina-directory-recovery-')))
  directories.push(root)
  await mkdir(join(root, 'tree'))
  await writeFile(join(root, 'main.typ'), '= Main')
  await writeFile(join(root, 'tree/notes.typ'), '= Original notes')
  const before = await snapshot.readProjectSnapshot(root)
  const desired = snapshot.snapshotFromWorkspace({ name: 'Directory recovery', mainFile: 'main.typ',
    files: { 'main.typ': '= Main' }, folders: [] })
  await writeFile(join(root, 'tree/external.typ'), '= Concurrent file')
  await expect(commitProjectSnapshot(root, before, desired)).rejects.toMatchObject({ code: 'ENOTEMPTY' })
  expect(await readFile(join(root, 'tree/notes.typ'), 'utf8')).toBe('= Original notes')
  expect(await readFile(join(root, 'tree/external.typ'), 'utf8')).toBe('= Concurrent file')
})

test.skipIf(process.platform === 'win32')('failed directory deletion restores original ordinary directory permissions', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tylina-directory-mode-recovery-')))
  directories.push(root)
  await mkdir(join(root, 'restricted/empty'), { recursive: true })
  await mkdir(join(root, 'blocked'))
  await chmod(join(root, 'restricted'), 0o770)
  await chmod(join(root, 'restricted/empty'), 0o700)
  await writeFile(join(root, 'main.typ'), '= Before')
  const before = await snapshot.readProjectSnapshot(root)
  const desired = snapshot.snapshotFromWorkspace({ name: 'Recovery', mainFile: 'main.typ',
    files: { 'main.typ': '= After' }, folders: [] })
  await writeFile(join(root, 'blocked/concurrent.txt'), 'External content')
  await expect(commitProjectSnapshot(root, before, desired)).rejects.toMatchObject({ code: 'ENOTEMPTY' })
  expect(await readFile(join(root, 'main.typ'), 'utf8')).toBe('= Before')
  expect(await readFile(join(root, 'blocked/concurrent.txt'), 'utf8')).toBe('External content')
  expect((await stat(join(root, 'restricted'))).mode & 0o777).toBe(0o770)
  expect((await stat(join(root, 'restricted/empty'))).mode & 0o777).toBe(0o700)
})

test('directory rollback reports an externally replaced source without overwriting it', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tylina-directory-external-recovery-')))
  directories.push(root)
  await mkdir(join(root, 'tree'))
  await writeFile(join(root, 'a.typ'), '= Original A')
  await writeFile(join(root, 'tree/b.typ'), '= Original B')
  const before = await snapshot.readProjectSnapshot(root)
  const desired = snapshot.snapshotFromWorkspace({ name: 'Recovery', mainFile: 'a.typ',
    files: { 'a.typ': '= Saved A' }, folders: [] })
  await writeFile(join(root, 'tree/external.txt'), 'External child')
  const read = snapshot.readProjectFile
  let replaced = false
  vi.spyOn(snapshot, 'readProjectFile').mockImplementation(async (...args) => {
    const file = await read(...args)
    if (args[1] === 'tree/b.typ' && !file && !replaced) {
      replaced = true
      await writeFile(join(root, 'a.typ'), '= External A')
    }
    return file
  })
  await expect(commitProjectSnapshot(root, before, desired)).rejects.toThrow(
    'The save did not complete and some files could not be restored or verified: a.typ. Inspect the disk before retrying.'
  )
  expect(replaced).toBe(true)
  expect(await readFile(join(root, 'a.typ'), 'utf8')).toBe('= External A')
  expect(await readFile(join(root, 'tree/b.typ'), 'utf8')).toBe('= Original B')
  expect(await readFile(join(root, 'tree/external.txt'), 'utf8')).toBe('External child')
})

test.each(['replace', 'create', 'delete', 'external-change'] as const)(
  'reports unconfirmed %s publication, preserves its disk state, and restores earlier verified writes', async (kind) => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'tylina-commit-readback-')))
    directories.push(root)
    await writeFile(join(root, 'a.typ'), '= Before A')
    if (kind !== 'create') await writeFile(join(root, 'b.typ'), '= Before B')
    const before = await snapshot.readProjectSnapshot(root)
    const desired = snapshot.snapshotFromWorkspace({
      name: 'Readback', mainFile: 'a.typ',
      files: { 'a.typ': '= After A', ...(kind === 'delete' ? {} : { 'b.typ': '= After B' }) }
    })
    const read = snapshot.readProjectFile
    let intercepted = false
    vi.spyOn(snapshot, 'readProjectFile').mockImplementation(async (...args) => {
      const file = await read(...args)
      const published = kind === 'delete' ? !file : file?.bytes.toString() === '= After B'
      if (args[1] === 'b.typ' && published && !intercepted) {
        intercepted = true
        if (kind === 'external-change') {
          await writeFile(join(root, 'b.typ'), '= External edit')
          return read(...args)
        }
        throw new Error('Readback unavailable')
      }
      return file
    })
    const publication = commitProjectSnapshot(root, before, desired)
    await expect(publication).rejects.toThrow(
      'The save did not complete and some files could not be restored or verified: b.typ. Inspect the disk before retrying.'
    )
    await expect(publication).rejects.toMatchObject({ cause: { message: kind === 'external-change'
      ? 'The project changed immediately after writing b.typ; inspect the disk before retrying' : 'Readback unavailable' } })
    expect(intercepted).toBe(true)
    expect(await readFile(join(root, 'a.typ'), 'utf8')).toBe('= Before A')
    if (kind === 'delete') await expect(readFile(join(root, 'b.typ'))).rejects.toMatchObject({ code: 'ENOENT' })
    else expect(await readFile(join(root, 'b.typ'), 'utf8')).toBe(kind === 'external-change' ? '= External edit' : '= After B')
  }
)
