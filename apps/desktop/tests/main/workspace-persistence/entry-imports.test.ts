import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, truncate, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, expect, test, vi } from 'vitest'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { createWorkspacePersistenceService } from '../../../src/main/workspace-persistence/service'
import { importNodeWorkspaceEntries } from '../../../../../packages/node-runtime/src/workspace/import'
import { createNodeWorkspaceFileCommands } from '@tylina/node-runtime/workspace'
import * as atomic from '../../../../../packages/node-runtime/src/atomic-file'

const directories: string[] = []
afterEach(async () => {
  vi.restoreAllMocks()
  await Promise.all(directories.splice(0).map(path => rm(path, { recursive: true, force: true })))
})
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'tylina-file-import-')); directories.push(root)
  const project = join(root, 'project'), source = join(root, 'source')
  await mkdir(project); await mkdir(source)
  await writeFile(join(project, 'main.typ'), '= Existing')
  await mkdir(join(source, 'selected/empty'), { recursive: true })
  await chmod(join(source, 'selected'), 0o770)
  await chmod(join(source, 'selected/empty'), 0o700)
  await writeFile(join(source, 'selected/notes.txt'), '\ufeffImported 中文\r\n')
  await chmod(join(source, 'selected/notes.txt'), 0o640)
  await writeFile(join(source, 'selected/image.png'), Buffer.from([0, 255, 128]))
  // Only the selected subtree is imported; unrelated large files must not be read or admitted.
  await writeFile(join(source, 'unrelated.bin'), '')
  await truncate(join(source, 'unrelated.bin'), 128 * 1024 * 1024)
  return { root, project, source }
}

for (const draft of [false, true]) test(`${draft ? 'Draft' : 'Folder'} imports return canonical file bytes and empty folders without changing main`, async () => {
  const { root, project, source } = await fixture()
  const service = createWorkspacePersistenceService({ settingsFilePath: join(root, 'settings.json'),
    recentFilePath: join(root, 'recent.json'), draftsDirPath: join(root, 'drafts') })
  const rootPath = draft ? '/drafts/imports' : project, main = `${rootPath}/main.typ`
  const initial: PersistedWorkspaceRecord = { rootPath, mainFilePath: main, activeSourceFilePath: main,
    files: { [main]: { path: main, contents: '= Existing' } }, resources: {} }
  try {
    if (draft) {
      const entry = { kind: 'untitled' as const, rootPath, mainFilePath: main, label: 'Imports', updatedAt: 1 }
      await service.saveSession({ version: 2, updatedAt: 1, sidebarCollapsed: false, mode: 'split',
        currentWorkspace: { workspaceRootPath: rootPath, activeSourceFilePath: main, entry }, recentEntries: [entry], draftWorkspace: initial })
    }
    const result = await service.importWorkspaceEntries({ rootPath, currentMainFilePath: main,
      sourcePaths: [join(source, 'selected')], targetParentPath: rootPath })
    expect(result?.files[`${rootPath}/selected/notes.txt`]?.contents).toBe('\ufeffImported 中文\r\n')
    expect(result?.resources[`${rootPath}/selected/image.png`]?.contentsBase64).toBe('AP+A')
    expect(result?.folders).toContain(`${rootPath}/selected/empty`)
    expect(result?.mainFilePath).toBe(main)
    expect(Object.keys(result!.files)).not.toContain(`${rootPath}/unrelated.bin`)
    if (process.platform !== 'win32') {
      const physical = draft ? join(root, 'drafts/imports') : project
      expect((await stat(join(physical, 'selected/notes.txt'))).mode & 0o777).toBe(0o640)
      expect((await stat(join(physical, 'selected'))).mode & 0o777).toBe(0o770)
      expect((await stat(join(physical, 'selected/empty'))).mode & 0o777).toBe(0o700)
    }
  } finally { service.dispose() }
})

test('an import batch rolls back its own earlier writes when a later publication fails', async () => {
  const { project, source } = await fixture()
  const original = atomic.writeNewAtomicBufferFile
  vi.spyOn(atomic, 'writeNewAtomicBufferFile').mockImplementation((path, bytes, mode) => {
    if (path.endsWith('notes.txt')) throw new Error('Disk full during import')
    return original(path, bytes, mode)
  })
  await expect(importNodeWorkspaceEntries(project, [join(source, 'selected')], '')).rejects.toThrow('Disk full during import')
  expect(await readdir(project)).toEqual(['main.typ'])
  expect(await readFile(join(project, 'main.typ'), 'utf8')).toBe('= Existing')
  expect(await readFile(join(source, 'selected/image.png'))).toEqual(Buffer.from([0, 255, 128]))
})

test('oversized selected files and destination collisions fail before publishing any import', async () => {
  const { project, source } = await fixture()
  await expect(importNodeWorkspaceEntries(project, [join(source, 'selected'), join(source, 'unrelated.bin')], '')).rejects.toThrow('64 MB')
  expect(await readdir(project)).toEqual(['main.typ'])
  await writeFile(join(source, 'main.typ'), 'Do not overwrite')
  await expect(importNodeWorkspaceEntries(project, [join(source, 'selected'), join(source, 'main.typ')], '')).rejects.toThrow('already exists')
  expect(await readdir(project)).toEqual(['main.typ'])
})

test('ordinary newly authored files keep the process umask instead of import permissions', async () => {
  const { project } = await fixture(), commands = createNodeWorkspaceFileCommands(await realpath(project))
  try {
    await commands.writeText('new.typ', '= New', null)
    if (process.platform !== 'win32') expect((await stat(join(project, 'new.typ'))).mode & 0o777).toBe(0o666 & ~process.umask())
  } finally { await commands.close() }
})
