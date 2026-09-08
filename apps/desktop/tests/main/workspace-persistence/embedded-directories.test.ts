import { expect, test, vi } from 'vitest'
import { createCallbackWorkspaceDatabase } from '../../../../../packages/browser-host/src/workspace/callback-database'
import { createEmbeddedWorkspaceFiles } from '../../../../../packages/browser-host/src/workspace/embedded-files'
import { readEmbeddedWorkspace } from '../../../../../packages/browser-host/src/workspace/embedding'
import { createWorkspaceMaterializer } from '../../../../../packages/browser-host/src/workspace/materialization'
import { BrowserWorkspaceStore } from '../../../../../packages/browser-host/src/workspace/store'
import { removeEntry } from '../../../../../packages/browser-host/src/workspace/model'
import { createBrowserWorkspacePersistence } from '../../../../../packages/browser-host/src/workspace/persistence'
import type { BrowserWorkspaceSurface } from '../../../../../packages/browser-host/src/workspace/surface'
const rootPath = '/workspaces/directories'
function setup() {
  const initial = readEmbeddedWorkspace({ name: 'Directories', mainFile: null, files: {}, folders: ['selected', 'unopened'] }, rootPath)
  const onSave = vi.fn(async () => ({ revision: 'saved' }))
  const database = createCallbackWorkspaceDatabase({ ...initial, revision: 'one', onSave })
  return { database, onSave }
}

test('permission discovery updates already known directories without creating a save', async () => {
  const { database, onSave } = setup()
  const entries = [{ name: 'selected', kind: 'directory' as const, version: 'one', mode: 0o700 },
    { name: 'unopened', kind: 'directory' as const, version: 'one' }]
  expect(await database.discoverDirectory(rootPath, entries)).toBe(true)
  expect((await database.readWorkspace(rootPath))!.entryModes).toEqual({ [`${rootPath}/selected`]: 0o700 })
  expect(await database.discoverDirectory(rootPath, entries)).toBe(false)
  expect(onSave).not.toHaveBeenCalled()
  database.close()
})

test('directory metadata does not invoke persistence and stale discovery cannot recreate deleted files', async () => {
  const { database, onSave } = setup()
  const entries = [{ name: 'one.typ', kind: 'file' as const, version: 'one' }]
  expect(await database.discoverDirectory(`${rootPath}/selected`, entries)).toBe(true)
  expect(onSave).not.toHaveBeenCalled()
  const epoch = database.materializationEpoch()
  await database.transaction(async (tx) => tx.writeWorkspace(removeEntry((await tx.readWorkspace(rootPath))!, `${rootPath}/selected/one.typ`)))
  expect(onSave).toHaveBeenCalledWith(expect.anything(), { revision: 'one', removals: { removedFiles: ['selected/one.typ'], removedFolders: [] } })
  expect(await database.discoverDirectory(`${rootPath}/selected`, entries, undefined, epoch)).toBe(false)
  await database.discoverDirectory(`${rootPath}/selected`, entries)
  expect((await database.readWorkspace(rootPath))!.filePaths).not.toContain(`${rootPath}/selected/one.typ`)
  database.close()
})

test('invalid and oversized listings are rejected atomically without publishing partial metadata', async () => {
  const { database } = setup()
  const before = await database.readWorkspace(rootPath)
  await expect(database.discoverDirectory(rootPath, [{ name: '../escape', kind: 'file', version: 'one' }])).rejects.toThrow()
  await expect(database.discoverDirectory(rootPath, Array.from({ length: 4097 }, (_, index) => ({ name: `${index}.typ`, kind: 'file' as const, version: 'one' })))).rejects.toThrow('4096')
  expect(await database.readWorkspace(rootPath)).toEqual(before)
  database.close()
})

test('folder materialization discovers only the selected subtree before reading its bytes', async () => {
  const { database, onSave } = setup()
  const store = new BrowserWorkspaceStore(database, 'directory-materialization')
  const reader = {
    readDirectory: vi.fn(async (path: string) => {
      if (path === 'selected') return [{ name: 'nested', kind: 'directory' as const, version: 'one' }]
      if (path === 'selected/nested') return [{ name: 'data.txt', kind: 'file' as const, version: 'one' }]
      throw new Error('An unrelated directory was enumerated')
    }),
    readFile: vi.fn(async (path: string) => {
      expect(path).toBe('selected/nested/data.txt')
      return { bytes: new TextEncoder().encode('Exact bytes'), version: 'one' }
    })
  }
  const files = createEmbeddedWorkspaceFiles(database, reader, vi.fn())
  const materialize = createWorkspaceMaterializer(store, files.read, new AbortController().signal, files.discover)
  const result = await materialize((await store.read(rootPath))!, `${rootPath}/selected`)
  expect(reader.readDirectory.mock.calls.map(([path]) => path)).toEqual(['selected', 'selected/nested'])
  expect(reader.readFile).toHaveBeenCalledOnce()
  expect(result.files[`${rootPath}/selected/nested/data.txt`].contents).toBe('Exact bytes')
  expect(onSave).not.toHaveBeenCalled()
  const persistence = createBrowserWorkspacePersistence(store, {} as BrowserWorkspaceSurface, undefined, materialize)
  await persistence.deleteWorkspaceEntry({ rootPath, path: `${rootPath}/selected`, currentMainFilePath: null })
  expect(onSave).toHaveBeenCalledWith(expect.anything(), { revision: 'one', removals: {
    removedFiles: ['selected/nested/data.txt'], removedFolders: ['selected', 'selected/nested']
  } })
  expect((await store.read(rootPath))!.folders).toEqual([`${rootPath}/unopened`])
  await database.discoverDirectory(rootPath, [{ name: 'selected', kind: 'directory', version: 'stale' }])
  expect((await store.read(rootPath))!.folders).toEqual([`${rootPath}/unopened`])
  files.dispose(); store.dispose()
})
