import { afterEach, expect, test } from 'vitest'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { writeExternalWorkspaceChanges } from '../../../src/main/workspace-persistence/durability'
import { refreshWorkspaceRecordFromDisk } from '../../../src/main/workspace-persistence/workspace-snapshot'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'

const directories: string[] = []
afterEach(async () => { for (const root of directories.splice(0)) await rm(root, { recursive: true, force: true }) })
async function fixture() {
  const rootPath = await mkdtemp(join(tmpdir(), 'tylina-file-lifecycle-'))
  directories.push(rootPath)
  const mainFilePath = join(rootPath, 'main.typ')
  await writeFile(mainFilePath, 'Original')
  const baseline: PersistedWorkspaceRecord = { rootPath, mainFilePath, activeSourceFilePath: mainFilePath,
    filePaths: [mainFilePath], files: { [mainFilePath]: { path: mainFilePath, contents: 'Original' } }, resources: {} }
  return { baseline, main: mainFilePath, added: join(rootPath, 'template.typ') }
}

test('single-file saves retain every managed file as the baseline for undo and redo', async () => {
  const { baseline, main, added } = await fixture()
  const workspace = { ...baseline, filePaths: [main, added], files: { ...baseline.files,
    [main]: { path: main, contents: '#include "template.typ"' }, [added]: { path: added, contents: 'Template' } } }
  const saved = await writeExternalWorkspaceChanges({ workspace, baseline, scope: 'file' })
  expect(saved.status).toBe('saved')
  if (saved.status !== 'saved') return
  expect(saved.workspace.files[added]?.contents).toBe('Template')
  const refreshed = await refreshWorkspaceRecordFromDisk({ rootPath: baseline.rootPath, scope: 'file',
    currentMainFilePath: main, loadedFilePaths: [main, added] })
  expect(refreshed.status).toBe('available')
  if (refreshed.status !== 'available') return
  expect(refreshed.workspace.files[added]?.contents).toBe('Template')
  const undone = await writeExternalWorkspaceChanges({ workspace: baseline, baseline: saved.workspace, scope: 'file' })
  expect(undone.status).toBe('saved')
  await expect(readFile(added)).rejects.toMatchObject({ code: 'ENOENT' })
  if (undone.status !== 'saved') return
  const redone = await writeExternalWorkspaceChanges({ workspace, baseline: undone.workspace, scope: 'file' })
  expect(redone.status).toBe('saved')
  expect(await readFile(main, 'utf8')).toBe('#include "template.typ"')
  expect(await readFile(added, 'utf8')).toBe('Template')
})

test('a concurrent change to a removed file rejects the whole save before changing the main file', async () => {
  const { baseline, main, added } = await fixture()
  await writeFile(added, 'External changes')
  const previous = { ...baseline, filePaths: [main, added], files: { ...baseline.files,
    [added]: { path: added, contents: 'Template' } } }
  const workspace = { ...baseline, files: { [main]: { path: main, contents: 'Changed' } } }
  expect(await writeExternalWorkspaceChanges({ workspace, baseline: previous, scope: 'file' })).toEqual({ status: 'conflict', paths: [added] })
  expect(await readFile(main, 'utf8')).toBe('Original')
  expect(await readFile(added, 'utf8')).toBe('External changes')
})

test('a file still listed in the index is unloaded, not deleted', async () => {
  const { baseline, main, added } = await fixture()
  await writeFile(added, 'Unloaded')
  const previous = { ...baseline, filePaths: [main, added], files: { ...baseline.files,
    [added]: { path: added, contents: 'Unloaded' } } }
  await writeExternalWorkspaceChanges({ workspace: { ...baseline, filePaths: [main, added] }, baseline: previous, scope: 'file' })
  expect(await readFile(added, 'utf8')).toBe('Unloaded')
})

test('File refresh retains enrolled resources and unloaded paths without enrolling unrelated siblings', async () => {
  const { baseline, main, added } = await fixture()
  const image = join(baseline.rootPath, 'image.png')
  await writeFile(added, 'Unloaded')
  await writeFile(image, new Uint8Array([137, 80, 78, 71, 0, 1]))
  await writeFile(join(baseline.rootPath, 'unrelated.typ'), 'Not part of this document')
  const result = await refreshWorkspaceRecordFromDisk({ rootPath: baseline.rootPath, scope: 'file',
    currentMainFilePath: main, loadedFilePaths: [main, image], filePaths: [main, added], resourcePaths: [image] })
  expect(result.status).toBe('available')
  if (result.status !== 'available') return
  expect(result.workspace.filePaths).toEqual([main, added])
  expect(Object.keys(result.workspace.files)).toEqual([main])
  expect(result.workspace.resources[image]).toMatchObject({ kind: 'image', contentsBase64: 'iVBORwAB' })
})
