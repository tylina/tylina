import { chmod, mkdir, mkdtemp, readFile, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, expect, test, vi } from 'vitest'
import * as atomic from '@tylina/node-runtime/atomic-file'
import { writePersistedDraftFile, type PersistedDraftFile } from '../../../src/main/workspace-persistence/drafts'

const directories: string[] = []
afterEach(async () => {
  vi.restoreAllMocks()
  await Promise.all(directories.splice(0).map(dir => rm(dir, { recursive: true, force: true })))
})
async function fixture(): Promise<PersistedDraftFile> {
  const dirPath = await realpath(await mkdtemp(join(tmpdir(), 'tylina-draft-write-failure-')))
  directories.push(dirPath)
  const rootPath = '/drafts/safe-save'
  const draft: PersistedDraftFile = { dirPath, metadataPath: join(dirPath, 'metadata.json'),
    metadata: { version: 1, kind: 'untitled', rootPath, mainFilePath: `${rootPath}/main.typ`,
      activeSourceFilePath: `${rootPath}/main.typ`, label: 'Draft', title: null, updatedAt: 1 },
    files: [{ storagePath: join(dirPath, 'main.typ'), contents: '= Original' }],
    resources: [{ storagePath: join(dirPath, 'assets/image.png'), contentsBase64: 'AP+A' }] }
  await writePersistedDraftFile(draft)
  return draft
}

function failWrite(path: string, message: string, observe?: () => Promise<void>) {
  const write = atomic.writeAtomicBufferFile
  let failed = false
  return vi.spyOn(atomic, 'writeAtomicBufferFile').mockImplementation(async (...args) => {
    if (!failed && args[0] === path) { failed = true; await observe?.(); throw new Error(message) }
    return write(...args)
  })
}

test('a failed source write leaves the old main, resources and metadata on disk', async () => {
  const draft = await fixture(), metadata = await readFile(draft.metadataPath)
  failWrite(draft.files[0].storagePath, 'Disk full')
  await expect(writePersistedDraftFile({ ...draft,
    files: [{ ...draft.files[0], contents: '= New' }], resources: [],
    metadata: { ...draft.metadata, updatedAt: 2 } })).rejects.toThrow('Disk full')
  expect(await readFile(draft.files[0].storagePath, 'utf8')).toBe('= Original')
  expect(await readFile(draft.resources[0].storagePath)).toEqual(Buffer.from('AP+A', 'base64'))
  expect(await readFile(draft.metadataPath)).toEqual(metadata)
})

test('a failed resource write cannot delete other files or publish new main metadata', async () => {
  const draft = await fixture(), metadata = await readFile(draft.metadataPath)
  const notes = join(draft.dirPath, 'notes.txt')
  await writeFile(notes, 'Keep these notes')
  failWrite(draft.resources[0].storagePath, 'Resource write failed')
  await expect(writePersistedDraftFile({ ...draft, files: [],
    resources: [{ ...draft.resources[0], contentsBase64: 'AQID' }],
    metadata: { ...draft.metadata, mainFilePath: null, activeSourceFilePath: null } })).rejects.toThrow('Resource write failed')
  expect(await readFile(draft.files[0].storagePath, 'utf8')).toBe('= Original')
  expect(await readFile(notes, 'utf8')).toBe('Keep these notes')
  expect(await readFile(draft.metadataPath)).toEqual(metadata)
})

test('editing source preserves unchanged resource and parent directory identities', async () => {
  const draft = await fixture(), image = draft.resources[0].storagePath
  const original = await stat(image), folder = await stat(join(draft.dirPath, 'assets'))
  await writePersistedDraftFile({ ...draft, files: [{ ...draft.files[0], contents: '= Changed' }] })
  expect((await stat(image)).ino).toBe(original.ino)
  expect((await stat(image)).mtimeMs).toBe(original.mtimeMs)
  expect((await stat(join(draft.dirPath, 'assets'))).ino).toBe(folder.ino)
})

test('failed metadata replacement keeps a removed main and its resources recoverable', async () => {
  const draft = await fixture(), metadata = await readFile(draft.metadataPath)
  failWrite(draft.metadataPath, 'Metadata write failed')
  await expect(writePersistedDraftFile({ ...draft, files: [], resources: [],
    metadata: { ...draft.metadata, mainFilePath: null, activeSourceFilePath: null } })).rejects.toThrow('Metadata write failed')
  expect(await readFile(draft.files[0].storagePath, 'utf8')).toBe('= Original')
  expect(await readFile(draft.resources[0].storagePath)).toEqual(Buffer.from('AP+A', 'base64'))
  expect(await readFile(draft.metadataPath)).toEqual(metadata)
})

test('saving cannot follow a linked parent out of the Draft directory', async () => {
  const draft = await fixture(), outside = await mkdtemp(join(tmpdir(), 'tylina-draft-outside-'))
  directories.push(outside)
  await writeFile(join(outside, 'notes.txt'), 'External notes')
  await symlink(outside, join(draft.dirPath, 'linked'), process.platform === 'win32' ? 'junction' : 'dir')
  await expect(writePersistedDraftFile({ ...draft, files: [...draft.files,
    { storagePath: join(draft.dirPath, 'linked/notes.txt'), contents: 'Overwrite' }] })).rejects.toThrow('unsupported filesystem entry')
  expect(await readFile(join(outside, 'notes.txt'), 'utf8')).toBe('External notes')
  expect(await readFile(draft.files[0].storagePath, 'utf8')).toBe('= Original')
})

test('a failed later metadata write rolls back already published source and resource edits', async () => {
  const draft = await fixture(), metadata = await readFile(draft.metadataPath)
  failWrite(draft.metadataPath, 'Late metadata failure', async () => {
    expect(await readFile(draft.files[0].storagePath, 'utf8')).toBe('= Changed before failure')
    expect(await readFile(draft.resources[0].storagePath)).toEqual(Buffer.from('AQID', 'base64'))
  })
  await expect(writePersistedDraftFile({ ...draft,
    files: [{ ...draft.files[0], contents: '= Changed before failure' }],
    resources: [{ ...draft.resources[0], contentsBase64: 'AQID' }],
    metadata: { ...draft.metadata, updatedAt: 2 } })).rejects.toThrow('Late metadata failure')
  expect(await readFile(draft.files[0].storagePath, 'utf8')).toBe('= Original')
  expect(await readFile(draft.resources[0].storagePath)).toEqual(Buffer.from('AP+A', 'base64'))
  expect(await readFile(draft.metadataPath)).toEqual(metadata)
})

test('rollback preserves external changes to an already published file and reports incomplete recovery', async () => {
  const draft = await fixture(), metadata = await readFile(draft.metadataPath)
  failWrite(draft.metadataPath, 'Metadata unavailable', async () => {
    await writeFile(draft.files[0].storagePath, 'External edit after publication')
  })
  await expect(writePersistedDraftFile({ ...draft,
    files: [{ ...draft.files[0], contents: '= Local edit' }],
    resources: [{ ...draft.resources[0], contentsBase64: 'AQID' }],
    metadata: { ...draft.metadata, updatedAt: 2 } })).rejects.toThrow('could not be restored or verified: main.typ')
  expect(await readFile(draft.files[0].storagePath, 'utf8')).toBe('External edit after publication')
  expect(await readFile(draft.resources[0].storagePath)).toEqual(Buffer.from('AP+A', 'base64'))
  expect(await readFile(draft.metadataPath)).toEqual(metadata)
})

test('a file changed externally before its deletion survives and rolls back the other Draft writes', async () => {
  const draft = await fixture(), metadata = await readFile(draft.metadataPath), notes = join(draft.dirPath, 'notes.txt')
  await writeFile(notes, 'Original notes')
  const write = atomic.writeAtomicBufferFile
  let changed = false
  vi.spyOn(atomic, 'writeAtomicBufferFile').mockImplementation(async (...args) => {
    if (!changed && args[0] === draft.metadataPath) { changed = true; await writeFile(notes, 'External notes') }
    return write(...args)
  })
  await expect(writePersistedDraftFile({ ...draft,
    files: [{ ...draft.files[0], contents: '= Local edit' }],
    metadata: { ...draft.metadata, updatedAt: 2 } })).rejects.toThrow('changed on disk')
  expect(await readFile(notes, 'utf8')).toBe('External notes')
  expect(await readFile(draft.files[0].storagePath, 'utf8')).toBe('= Original')
  expect(await readFile(draft.metadataPath)).toEqual(metadata)
})


test('an unexpected child prevents directory deletion and restores removed directories with their permissions', async () => {
  const draft = await fixture(), metadata = await readFile(draft.metadataPath)
  const old = join(draft.dirPath, 'old'), empty = join(old, 'empty'), external = join(old, 'external.txt')
  await mkdir(empty, { recursive: true }); await chmod(old, 0o770); await chmod(empty, 0o750)
  const write = atomic.writeAtomicBufferFile
  let changed = false
  vi.spyOn(atomic, 'writeAtomicBufferFile').mockImplementation(async (...args) => {
    if (!changed && args[0] === draft.metadataPath) { changed = true; await writeFile(external, 'Keep external') }
    return write(...args)
  })
  await expect(writePersistedDraftFile({ ...draft, metadata: { ...draft.metadata, updatedAt: 2 } })).rejects.toThrow()
  expect(await readFile(external, 'utf8')).toBe('Keep external')
  const restoredOld = await stat(old), restoredEmpty = await stat(empty)
  expect(restoredOld.isDirectory()).toBe(true)
  expect(restoredEmpty.isDirectory()).toBe(true)
  if (process.platform !== 'win32') {
    expect(restoredOld.mode & 0o777).toBe(0o770)
    expect(restoredEmpty.mode & 0o777).toBe(0o750)
  }
  expect(await readFile(draft.metadataPath)).toEqual(metadata)
})
