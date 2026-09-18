// @vitest-environment happy-dom
import { isWorkspaceContentDirty } from '../../src/workspace/durability-model'
import { createMainlessSourceOwner } from '../../src/workspace/mainless-source-owner'
import { afterEach, expect, test, vi } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'
import type { PersistedWorkspaceRecord, WorkspacePersistenceApi } from '@tylina/editor-host/workspace-persistence'
import { createEditorFileOwner } from '../../src/workspace/agent-file-owner'
import { createEditorFileCommandHandler } from '../../src/document-tools/file-commands'
import { createInitialEditorStateFromWorkspace } from '../../src/editor/state'
import { EditorSourceRuntime, type WorkspaceRefreshOptions } from '../../src/editor/source-repository/editor-source-runtime'
import { projectWorkspaceSourceSnapshot, projectWorkspaceSourceChange } from '../../src/editor/source-repository/editor-state-projection'

const runtimes: EditorSourceRuntime[] = []
afterEach(() => { for (const runtime of runtimes.splice(0)) runtime.dispose() })
function setup() {
  const workspace = createWorkspaceState({ rootPath: '/workspace', mainFilePath: '/workspace/main.typ',
    files: { '/workspace/main.typ': 'Main' }, filePaths: ['/workspace/main.typ', '/workspace/chapter.typ'] })
  const runtime = new EditorSourceRuntime({ workspace }); runtimes.push(runtime)
  const state = { current: createInitialEditorStateFromWorkspace(workspace) }
  runtime.setChangeHandler((change) => { state.current = projectWorkspaceSourceChange(state.current, change) })
  const disk: { current: PersistedWorkspaceRecord | null } = { current: { rootPath: workspace.rootPath,
    mainFilePath: workspace.mainFilePath, activeSourceFilePath: workspace.mainFilePath,
    files: workspace.files, resources: {}, filePaths: workspace.filePaths } }
  const readWorkspaceFile = vi.fn(async () => ({ bytes: new TextEncoder().encode('Original chapter'), version: 'disk-v1' }))
  const readWorkspaceDirectoryEntries = vi.fn(async () => [{ name: 'unread-folder', kind: 'directory' as const, version: 'disk-v1' }])
  const persist = vi.fn(async () => true)
  const replace = (next: typeof state.current, options?: WorkspaceRefreshOptions) => { runtime.syncWorkspace(next.workspace, options); state.current = projectWorkspaceSourceSnapshot(next, runtime.repository.getSnapshot()) }
  let epoch = 0
  const browsing = { current: null as PersistedWorkspaceRecord | null }
  const mainless = createMainlessSourceOwner({ runtime: { current: runtime }, record: browsing, editorState: state,
    renderRecord() {}, setEditorState(next) { state.current = next }, folderPaths: () => [] })
  runtime.setChangeHandler((change) => { if (!mainless.project(change)) state.current = projectWorkspaceSourceChange(state.current, change) })
  const owner = createEditorFileOwner({ api: { readWorkspaceFile, readWorkspaceDirectoryEntries } as unknown as WorkspacePersistenceApi,
    editorStateRef: state, browsingWorkspaceRef: browsing, diskWorkspaceRef: disk, folderPathsRef: { current: [] },
    identity: () => epoch, setBrowsingWorkspace: mainless.setRecord,
    canEditBrowsingWorkspace: () => !runtime.repository.hasActiveComposition(), setFolderPaths: vi.fn(), replaceEditorState: replace,
    applyExternalRefresh: (_before, next) => replace(next, { history: 'external' }), persist })
  const command = createEditorFileCommandHandler(owner, () => runtime.repository.hasActiveComposition())!
  const run = (operation: Parameters<typeof command>[0]['operation'], args: Record<string, unknown>,
    expectedSourceRevision?: number, signal?: AbortSignal) => command({ kind: 'file-command', operation, args,
      ...(expectedSourceRevision === undefined ? {} : { expectedSourceRevision }) }, signal)
  return { owner, runtime, state, disk, readWorkspaceFile, readWorkspaceDirectoryEntries, persist, run, changeLifetime: () => { epoch++ } }
}

test('lazy Agent reads retain active file, baseline and original bytes for exact-edit Undo', async () => {
  const { run, runtime, state, disk, persist } = setup()
  const read = await run('read', { file: 'chapter.typ' })
  expect(read.text).toBe('Original chapter')
  expect(state.current.activeSourceFilePath).toBe('/workspace/main.typ')
  expect(disk.current?.files['/workspace/chapter.typ'].contents).toBe('Original chapter')
  const write = await run('edit', { file: 'chapter.typ', expectedVersion: read.version,
    edits: [{ start: 0, end: 8, text: 'Edited' }] })
  expect(write).toMatchObject({ applied: true, saved: true })
  expect(await run('save', {})).toEqual({ saved: true })
  expect(state.current.workspace.files['/workspace/chapter.typ'].contents).toBe('Edited chapter')
  expect((await runtime.repository.undo('/workspace/main.typ')).status).toBe('applied')
  expect(runtime.repository.getSnapshot().files.get('/workspace/chapter.typ')?.text.getText()).toBe('Original chapter')
  expect(state.current.workspace.files['/workspace/chapter.typ'].contents).toBe('Original chapter')
  expect(persist).toHaveBeenCalledTimes(2)
})

test('same-root lifecycle replacement discards read bytes before admission or baseline updates', async () => {
  const { run, readWorkspaceFile, changeLifetime, disk, state } = setup()
  const baseline = disk.current
  readWorkspaceFile.mockImplementationOnce(async () => {
    changeLifetime(); return { bytes: new TextEncoder().encode('Late'), version: 'late' }
  })
  await expect(run('read', { file: 'chapter.typ' })).rejects.toThrow('no longer open')
  expect(disk.current).toBe(baseline)
  expect(state.current.workspace.files['/workspace/chapter.typ']).toBeUndefined()
})

test('rejects an Agent edit when another imported file changes after preflight', async () => {
  const { owner, run } = setup()
  owner.commit([
    { path: '/workspace/main.typ', contents: '#include "dependency.typ"\n= Main' },
    { path: '/workspace/dependency.typ', contents: '= Dependency' }
  ])
  const main = await run('read', { file: 'main.typ' })
  const expectedSourceRevision = owner.sourceRevision!()

  owner.commit([{
    path: '/workspace/dependency.typ',
    contents: '= Human dependency edit'
  }])

  await expect(run('edit', {
    file: 'main.typ',
    expectedVersion: main.version,
    edits: [{ start: 28, end: 32, text: 'Agent' }]
  }, expectedSourceRevision)).rejects.toThrow('workspace changed')
  expect(owner.snapshot().files['/workspace/main.typ'].contents)
    .toBe('#include "dependency.typ"\n= Main')
  expect(owner.snapshot().files['/workspace/dependency.typ'].contents)
    .toBe('= Human dependency edit')
})

test('a canonical deletion does not resurrect from pending disk contents', async () => {
  const { owner, state, disk, readWorkspaceFile } = setup()
  disk.current = { ...disk.current!, files: { ...disk.current!.files, '/workspace/deleted.typ': { path: '/workspace/deleted.typ', contents: 'Deleted' } } }
  await owner.materialize('/workspace/deleted.typ')
  expect(readWorkspaceFile).not.toHaveBeenCalled()
  expect(state.current.workspace.files['/workspace/deleted.typ']).toBeUndefined()
})

test('deleting main and creating another file is one mainless transaction with normal Undo', async () => {
  const { owner, runtime, persist } = setup()
  owner.commit([{ path: '/workspace/created.typ', contents: 'Created' },
    { path: '/workspace/main.typ', contents: null }])
  expect(owner.snapshot().mainFilePath).toBeNull()
  expect(owner.snapshot().files['/workspace/main.typ']).toBeUndefined()
  expect(owner.snapshot().files['/workspace/created.typ'].contents).toBe('Created')
  expect(owner.canEdit()).toBe(true)
  expect(persist).not.toHaveBeenCalled()
  await runtime.repository.undo('/workspace/main.typ')
  expect(owner.snapshot().mainFilePath).toBe('/workspace/main.typ')
  expect(owner.snapshot().files['/workspace/main.typ'].contents).toBe('Main')
  expect(owner.snapshot().files['/workspace/created.typ']).toBeUndefined()
})


test('directory discovery advances metadata baseline without loading bytes or creating a dirty edit', async () => {
  const { owner, disk, runtime, readWorkspaceFile } = setup()
  await owner.discoverDirectory!('/workspace')
  expect(runtime.repository.getSnapshot().folders).toEqual(['/workspace/unread-folder'])
  expect(disk.current?.folders).toEqual(['/workspace/unread-folder'])
  expect(isWorkspaceContentDirty({ current: owner.snapshot(), baseline: disk.current })).toBe(false)
  expect(readWorkspaceFile).not.toHaveBeenCalled()
  expect((await runtime.repository.undo('/workspace/main.typ')).status).toBe('noop')
})

for (const mainless of [false, true]) {
  test(`directory discovery retains nested metadata without loading siblings (mainless=${mainless})`, async () => {
    const f = setup()
    if (mainless) f.owner.commit([{ path: '/workspace/main.typ', contents: null }])
    await f.owner.discoverDirectory!('/workspace')
    f.readWorkspaceDirectoryEntries.mockResolvedValueOnce([{ name: 'nested', kind: 'directory', version: 'disk-v2' }])
    await f.owner.discoverDirectory!('/workspace/unread-folder')
    expect(f.owner.snapshot().folders).toEqual(['/workspace/unread-folder', '/workspace/unread-folder/nested'])
    expect(f.runtime.repository.getSnapshot().folders).toEqual(f.owner.snapshot().folders)
    expect(f.readWorkspaceFile).not.toHaveBeenCalled()
  })

  test(`a removed parent discards its pending child listing (mainless=${mainless})`, async () => {
    const f = setup()
    if (mainless) f.owner.commit([{ path: '/workspace/main.typ', contents: null }])
    await f.owner.discoverDirectory!('/workspace')
    f.readWorkspaceDirectoryEntries.mockImplementationOnce(async () => {
      f.owner.applyEntrySnapshot({ ...f.owner.snapshot(), folders: [] })
      return [{ name: 'nested', kind: 'directory', version: 'disk-v1' }]
    })
    await f.owner.discoverDirectory!('/workspace/unread-folder')
    expect(f.owner.snapshot().folders).toEqual([])
    expect(f.runtime.repository.getSnapshot().folders).toEqual([])
    expect(f.disk.current?.folders).toEqual(['/workspace/unread-folder'])
  })

  test(`pending directory discovery cannot resurrect a deleted directory (mainless=${mainless})`, async () => {
    const f = setup()
    if (mainless) f.owner.commit([{ path: '/workspace/main.typ', contents: null }])
    await f.owner.discoverDirectory!('/workspace')
    f.readWorkspaceDirectoryEntries.mockImplementationOnce(async () => {
      f.owner.applyEntrySnapshot({ ...f.owner.snapshot(), folders: [] })
      return [{ name: 'unread-folder', kind: 'directory', version: 'disk-v1' }]
    })
    await f.owner.discoverDirectory!('/workspace')
    expect(f.owner.snapshot().folders).toEqual([])
    expect(f.runtime.repository.getSnapshot().folders).toEqual([])
    expect(f.disk.current?.folders).toEqual(['/workspace/unread-folder'])
  })
}

test('one entry snapshot applies both a path move and referring source edits through Undo and Redo', async () => {
  const { owner, runtime, state } = setup()
  await owner.materialize('/workspace/chapter.typ')
  owner.commit([{ path: '/workspace/main.typ', contents: '#include "chapter.typ"' }])
  const before = owner.snapshot()
  const destination = '/workspace/renamed.typ'
  const next: PersistedWorkspaceRecord = { ...before,
    filePaths: ['/workspace/main.typ', destination],
    files: {
      '/workspace/main.typ': { path: '/workspace/main.typ', contents: '#include "renamed.typ"' },
      [destination]: { ...before.files['/workspace/chapter.typ'], path: destination }
    }
  }
  owner.applyEntrySnapshot(next, { fromPath: '/workspace/chapter.typ', toPath: destination })
  expect(state.current.workspace.files['/workspace/main.typ'].contents).toBe('#include "renamed.typ"')
  expect(state.current.workspace.files[destination].contents).toBe('Original chapter')
  expect(state.current.workspace.files['/workspace/chapter.typ']).toBeUndefined()
  expect((await runtime.repository.undo('/workspace/main.typ')).status).toBe('applied')
  expect(state.current.workspace.files['/workspace/main.typ'].contents).toBe('#include "chapter.typ"')
  expect(state.current.workspace.files['/workspace/chapter.typ'].contents).toBe('Original chapter')
  expect(state.current.workspace.files[destination]).toBeUndefined()
  expect((await runtime.repository.redo('/workspace/main.typ')).status).toBe('applied')
  expect(state.current.workspace.files['/workspace/main.typ'].contents).toBe('#include "renamed.typ"')
  expect(state.current.workspace.files[destination].contents).toBe('Original chapter')
})
