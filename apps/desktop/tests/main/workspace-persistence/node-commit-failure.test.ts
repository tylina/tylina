import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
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
