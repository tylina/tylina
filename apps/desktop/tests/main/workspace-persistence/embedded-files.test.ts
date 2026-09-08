import { describe, it, expect, vi } from 'vitest'
import { createCallbackWorkspaceDatabase } from '../../../../../packages/browser-host/src/workspace/callback-database'
import { createEmbeddedWorkspaceFiles } from '../../../../../packages/browser-host/src/workspace/embedded-files'
import { readEmbeddedWorkspace } from '../../../../../packages/browser-host/src/workspace/embedding'
import { mergeWorkspaceChanges, removeEntry } from '../../../../../packages/browser-host/src/workspace/model'
import { createWorkspaceMaterializer } from '../../../../../packages/browser-host/src/workspace/materialization'
import { createBrowserWorkspacePersistence } from '../../../../../packages/browser-host/src/workspace/persistence'
import { BrowserWorkspaceStore } from '../../../../../packages/browser-host/src/workspace/store'
import type { BrowserWorkspaceSurface } from '../../../../../packages/browser-host/src/workspace/surface'
const setup = () => {
  const initial = readEmbeddedWorkspace({ name: 'Host FS', mainFile: 'main.typ', files: { 'main.typ': 'Original' },
    filePaths: ['main.typ', 'part.typ', 'big.bin'] }, '/workspaces/test')
  const onSave = vi.fn(async () => ({ revision: 'saved' }))
  const database = createCallbackWorkspaceDatabase({ ...initial, revision: 'initial', onSave })
  return { initial, database, onSave }
}
describe('host-backed files', () => {
  it('materializes bytes once without saving and retains unmaterialized directory entries when editing', async () => {
    const { initial, database, onSave } = setup()
    let finish!: (value: { bytes: Uint8Array; version: string; mode?: number }) => void
    const reader = { readFile: vi.fn(() => new Promise<{ bytes: Uint8Array; version: string; mode?: number }>((resolve) => { finish = resolve })) }
    const notify = vi.fn()
    const files = createEmbeddedWorkspaceFiles(database, reader, notify)
    const a = files.read(initial.workspace.rootPath, ['/workspaces/test/part.typ'])
    const b = files.read(initial.workspace.rootPath, ['/workspaces/test/part.typ'])
    await vi.waitFor(() => expect(reader.readFile).toHaveBeenCalledOnce())
    finish({ bytes: new TextEncoder().encode('\uFEFFIncluded\r\n'), version: 'v1', mode: 0o750 })
    await Promise.all([a, b])
    const current = (await database.readWorkspace(initial.workspace.rootPath))!
    expect(current.files['/workspaces/test/part.typ'].contents).toBe('\uFEFFIncluded\r\n')
    expect(current.entryModes?.['/workspaces/test/part.typ']).toBe(0o750)
    expect(current.filePaths).toContain('/workspaces/test/big.bin')
    expect(onSave).not.toHaveBeenCalled()
    expect(notify).toHaveBeenCalledOnce()
    const desired = structuredClone(initial.workspace)
    desired.files['/workspaces/test/main.typ'].contents = 'Edited'
    const merged = mergeWorkspaceChanges(current, initial.workspace, desired)
    expect(merged.workspace.entryModes?.['/workspaces/test/part.typ']).toBe(0o750)
    expect(merged.conflicts).toEqual([])
    expect(merged.workspace.files['/workspaces/test/part.typ']).toBeDefined()
    expect(merged.workspace.filePaths).toContain('/workspaces/test/big.bin')
    files.dispose(); database.close()
  })
  it('does not refetch an explicitly deleted file or replace a new edit with a late read', async () => {
    const { initial, database } = setup()
    await database.materialize([{ path: 'part.typ', bytes: new TextEncoder().encode('Original part') }])
    await database.transaction(async (tx) => {
      tx.writeWorkspace(removeEntry((await tx.readWorkspace(initial.workspace.rootPath))!, '/workspaces/test/part.typ'))
    })
    expect(await database.materialize([{ path: 'part.typ', bytes: new TextEncoder().encode('Stale part') }])).toEqual([])
    expect((await database.readWorkspace(initial.workspace.rootPath))!.files['/workspaces/test/part.typ']).toBeUndefined()
    database.close()
  })
  it('disposal prevents an old host read from entering another workspace', async () => {
    const { initial, database, onSave } = setup()
    let finish!: (value: { bytes: Uint8Array; version: string }) => void
    const reader = { readFile: vi.fn(() => new Promise<{ bytes: Uint8Array; version: string }>((resolve) => { finish = resolve })) }
    const files = createEmbeddedWorkspaceFiles(database, reader, vi.fn())
    const read = files.read(initial.workspace.rootPath, ['/workspaces/test/part.typ'])
    const rejected = expect(read).rejects.toThrow()
    await vi.waitFor(() => expect(reader.readFile).toHaveBeenCalledOnce())
    files.dispose()
    finish({ bytes: new TextEncoder().encode('Old session'), version: 'v1' })
    await rejected
    expect((await database.readWorkspace(initial.workspace.rootPath))!.files['/workspaces/test/part.typ']).toBeUndefined()
    expect(onSave).not.toHaveBeenCalled()
    database.close()
  })
  it('a host refresh fences a pending read and the next request reads the current host version', async () => {
    const { initial, database } = setup()
    const epoch = database.materializationEpoch()
    await database.refresh(initial.workspace, { expectedRevision: 'initial', revision: 'external' })
    expect(await database.materialize([{ path: 'part.typ', bytes: new TextEncoder().encode('Old') }], undefined, epoch)).toEqual([])
    expect(await database.materialize([{ path: 'part.typ', bytes: new TextEncoder().encode('New') }])).toEqual(['/workspaces/test/part.typ'])
    database.close()
  })
  it('a host can recreate a deleted file as an unloaded index entry', async () => {
    const { initial, database } = setup()
    await database.transaction(async (tx) => {
      tx.writeWorkspace(removeEntry((await tx.readWorkspace(initial.workspace.rootPath))!, '/workspaces/test/part.typ'))
    })
    expect(await database.materialize([{ path: 'part.typ', bytes: new TextEncoder().encode('Stale') }])).toEqual([])
    await database.refresh(initial.workspace, { expectedRevision: 'saved', revision: 'recreated' })
    expect(await database.materialize([{ path: 'part.typ', bytes: new TextEncoder().encode('Recreated') }])).toEqual(['/workspaces/test/part.typ'])
    database.close()
  })
  it('renaming an unloaded file reads its exact bytes and leaves other indexed entries untouched', async () => {
    const { initial, database, onSave } = setup()
    const store = new BrowserWorkspaceStore(database, 'rename-lazy-test')
    const reader = { readFile: vi.fn(async (_path: string) => ({ bytes: new TextEncoder().encode('\uFEFFPart\r\n'), version: 'v1' })) }
    const files = createEmbeddedWorkspaceFiles(database, reader, vi.fn())
    const materialize = createWorkspaceMaterializer(store, files.read, new AbortController().signal)
    const persistence = createBrowserWorkspacePersistence(store, {} as BrowserWorkspaceSurface, undefined, materialize)
    const result = await persistence.renameWorkspaceEntry({ rootPath: initial.workspace.rootPath,
      path: '/workspaces/test/part.typ', name: 'renamed.typ', currentMainFilePath: '/workspaces/test/main.typ' })
    expect(result).not.toBeNull()
    if (!result) throw new Error('The rename was cancelled')
    expect(reader.readFile).toHaveBeenCalledOnce()
    expect(reader.readFile.mock.calls[0][0]).toBe('part.typ')
    expect(result.workspace.files['/workspaces/test/renamed.typ'].contents).toBe('\uFEFFPart\r\n')
    expect(result.workspace.filePaths).toContain('/workspaces/test/big.bin')
    expect(result.workspace.filePaths).not.toContain('/workspaces/test/part.typ')
    expect(onSave).toHaveBeenCalledOnce()
    expect(onSave).toHaveBeenCalledWith(expect.anything(), {
      revision: 'initial', removals: { removedFiles: ['part.typ'], removedFolders: [] }
    })
    files.dispose(); store.dispose()
  })
})
