import { mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, expect, test, vi } from 'vitest'
import * as atomic from '../../../src/main/workspace-persistence/atomic-file'
import { writePersistedDraftFile, type PersistedDraftFile } from '../../../src/main/workspace-persistence/drafts'

const directories: string[] = []
afterEach(async () => {
  vi.restoreAllMocks()
  await Promise.all(directories.splice(0).map(dir => rm(dir, { recursive: true, force: true })))
})
async function fixture(): Promise<PersistedDraftFile> {
  const dirPath = await mkdtemp(join(tmpdir(), 'tylina-draft-write-failure-'))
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

test('a failed source write leaves the old main, resources and metadata on disk', async () => {
  const draft = await fixture(), metadata = await readFile(draft.metadataPath)
  vi.spyOn(atomic, 'writeAtomicTextFile').mockRejectedValueOnce(new Error('Disk full'))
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
  vi.spyOn(atomic, 'writeAtomicBufferFile').mockRejectedValueOnce(new Error('Resource write failed'))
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
  const bufferWrite = vi.spyOn(atomic, 'writeAtomicBufferFile')
  await writePersistedDraftFile({ ...draft, files: [{ ...draft.files[0], contents: '= Changed' }] })
  expect(bufferWrite).not.toHaveBeenCalled()
  expect((await stat(image)).ino).toBe(original.ino)
  expect((await stat(image)).mtimeMs).toBe(original.mtimeMs)
  expect((await stat(join(draft.dirPath, 'assets'))).ino).toBe(folder.ino)
})

test('failed metadata replacement keeps a removed main and its resources recoverable', async () => {
  const draft = await fixture(), metadata = await readFile(draft.metadataPath)
  vi.spyOn(atomic, 'writeAtomicTextFile').mockRejectedValueOnce(new Error('Metadata write failed'))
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
