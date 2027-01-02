// @vitest-environment happy-dom
import { isWorkspaceContentDirty } from '../../src/workspace/durability-model'
import { createMainlessSourceOwner } from '../../src/workspace/mainless-source-owner'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'
import type { PersistedWorkspaceRecord, WorkspacePersistenceApi } from '@tylina/editor-host/workspace-persistence'
import { createEditorFileOwner } from '../../src/workspace/agent-file-owner'
import { createEditorFileCommandHandler, prepareReviewedTypstReplacement } from '../../src/document-tools/file-commands'
import { createTypstReviewSession } from '../../src/document-tools/review-session'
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

test('a reviewed single-file Apply uses the live editor history and cannot replay after a failed save', async () => {
  const { owner, run, runtime, persist } = setup()
  owner.commit([
    { path: '/workspace/main.typ', contents: '#include "chapter.typ"\r\n' },
    { path: '/workspace/chapter.typ', contents: 'Human observation.\r\n' }
  ])
  const read = await run('read', { file: 'chapter.typ' })
  const signal = new AbortController().signal
  const proposal = await prepareReviewedTypstReplacement(owner, () => false, {
    file: 'chapter.typ', source: 'Human observation.\nReviewed addition.\n',
    expectedVersion: String(read.version), expectedSourceRevision: owner.sourceRevision!()
  }, signal)
  expect(proposal.before).toBe('Human observation.\r\n')
  expect(proposal.after).toBe('Human observation.\r\nReviewed addition.\r\n')
  expect(persist).not.toHaveBeenCalled()
  persist.mockRejectedValueOnce(new Error('Host save failed'))
  await expect(proposal.apply(signal)).resolves.toMatchObject({ applied: true, saved: false })
  expect(owner.snapshot().files['/workspace/chapter.typ'].contents).toBe(proposal.after)
  expect(owner.snapshot().files['/workspace/main.typ'].contents).toBe('#include "chapter.typ"\r\n')
  await expect(proposal.apply(signal)).rejects.toThrow('already attempted')
  expect(persist).toHaveBeenCalledOnce()
  expect((await runtime.repository.undo('/workspace/main.typ')).status).toBe('applied')
  expect(owner.snapshot().files['/workspace/chapter.typ'].contents).toBe(proposal.before)
})

test('reviewed Apply fails after a dependency change or same-path reopening', async () => {
  const { owner, run, changeLifetime, persist } = setup()
  owner.commit([{ path: '/workspace/chapter.typ', contents: 'Human observation.' }])
  const read = await run('read', { file: 'chapter.typ' })
  const signal = new AbortController().signal
  const prepare = () => prepareReviewedTypstReplacement(owner, () => false, {
    file: 'chapter.typ', source: 'Reviewed addition.',
    expectedVersion: String(read.version), expectedSourceRevision: owner.sourceRevision!()
  }, signal)
  const stale = await prepare()
  owner.commit([{ path: '/workspace/main.typ', contents: '#include "chapter.typ"' }])
  await expect(stale.apply(signal)).rejects.toThrow('workspace changed')
  const reopened = await prepare()
  changeLifetime()
  await expect(reopened.apply(signal)).rejects.toThrow('no longer open')
  expect(owner.snapshot().files['/workspace/main.typ'].contents).toBe('#include "chapter.typ"')
  expect(owner.snapshot().files['/workspace/chapter.typ'].contents).toBe('Human observation.')
  expect(persist).not.toHaveBeenCalled()
})

test('explicit Apply saves the reviewed CRLF through the owner without touching the other file', async () => {
  const { owner, run, persist } = setup()
  owner.commit([{ path: '/workspace/chapter.typ', contents: 'Live chapter.\r\n' }])
  const directory = await mkdtemp(join(tmpdir(), 'tylina-reviewed-owner-'))
  const mainFile = join(directory, 'main.typ'), chapterFile = join(directory, 'chapter.typ')
  const signal = new AbortController().signal
  try {
    await Promise.all([writeFile(mainFile, 'Main'), writeFile(chapterFile, 'Disk baseline.\r\n')])
    persist.mockImplementation(async () => {
      await writeFile(chapterFile, owner.snapshot().files['/workspace/chapter.typ'].contents)
      return true
    })
    const read = await run('read', { file: 'chapter.typ' })
    const review = await prepareReviewedTypstReplacement(owner, () => false, {
      file: 'chapter.typ', source: 'Live chapter.\nReviewed addition.\n',
      expectedVersion: String(read.version), expectedSourceRevision: owner.sourceRevision!()
    }, signal)
    expect(await readFile(chapterFile, 'utf8')).toBe('Disk baseline.\r\n')
    await expect(review.apply(signal)).resolves.toMatchObject({ applied: true, saved: true })
    expect(await readFile(chapterFile, 'utf8')).toBe('Live chapter.\r\nReviewed addition.\r\n')
    expect(await readFile(mainFile, 'utf8')).toBe('Main')
    expect(persist).toHaveBeenCalledOnce()
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test('changing the main document invalidates a reviewed edit of the old workspace context', async () => {
  const { owner, run, persist } = setup()
  owner.commit([{ path: '/workspace/chapter.typ', contents: 'Chapter.' }])
  const read = await run('read', { file: 'chapter.typ' })
  const signal = new AbortController().signal
  const review = await prepareReviewedTypstReplacement(owner, () => false, {
    file: 'chapter.typ', source: 'Reviewed.',
    expectedVersion: String(read.version), expectedSourceRevision: owner.sourceRevision!()
  }, signal)
  owner.applyEntrySnapshot({ ...owner.snapshot(), mainFilePath: '/workspace/chapter.typ' })
  expect(owner.snapshot().mainFilePath).toBe('/workspace/chapter.typ')
  await expect(review.apply(signal)).rejects.toThrow('no longer open')
  expect(owner.snapshot().files['/workspace/chapter.typ'].contents).toBe('Chapter.')
  expect(persist).not.toHaveBeenCalled()
})

test('owner review survives both RPC deadlines and applies precisely once to disk', async () => {
  const { owner, run, persist, runtime } = setup()
  const connection = new AbortController(), request = new AbortController()
  let now = 0
  const session = createTypstReviewSession(connection.signal, () => now)
  const directory = await mkdtemp(join(tmpdir(), 'tylina-review-session-'))
  const target = join(directory, 'chapter.typ')
  try {
    await writeFile(target, 'Before.\r\n')
    owner.commit([{ path: '/workspace/chapter.typ', contents: 'Before.\r\n' }])
    persist.mockImplementation(async () => {
      await writeFile(target, owner.snapshot().files['/workspace/chapter.typ'].contents)
      return true
    })
    const read = await run('read', { file: 'chapter.typ' })
    const prepared = await prepareReviewedTypstReplacement(owner, () => false, {
      file: 'chapter.typ', source: 'After.\n',
      expectedVersion: String(read.version), expectedSourceRevision: owner.sourceRevision!()
    }, request.signal)
    const result = session.remote.enqueue('chapter.typ', prepared)
    const unrelatedSession = createTypstReviewSession(new AbortController().signal, () => now)
    expect(unrelatedSession.remote.status(result.id)).toBeNull()
    request.abort()
    now = 121_000
    expect(session.remote.status(result.id)).toEqual({ state: 'pending' })
    expect(session.owner.review()).toEqual({ id: result.id, file: 'chapter.typ', before: 'Before.\r\n', after: 'After.\r\n' })
    expect(await readFile(target, 'utf8')).toBe('Before.\r\n')
    expect(persist).not.toHaveBeenCalled()
    const approving = session.owner.resolve(result.id, true)
    expect(session.remote.status(result.id)).toEqual({ state: 'applying' })
    await expect(session.owner.resolve(result.id, true)).resolves.toBe(false)
    await expect(approving).resolves.toBe(true)
    expect(session.remote.status(result.id)).toMatchObject({ state: 'applied', receipt: { applied: true, saved: true } })
    expect(await readFile(target, 'utf8')).toBe('After.\r\n')
    expect(persist).toHaveBeenCalledOnce()
    expect((await runtime.repository.undo('/workspace/main.typ')).status).toBe('applied')
    expect(owner.snapshot().files['/workspace/chapter.typ'].contents).toBe('Before.\r\n')
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test.each(['expired', 'declined', 'revoked', 'stale'] as const)('%s reviews never write', async (reason) => {
  const { owner, run, persist } = setup()
  const connection = new AbortController()
  let now = 0
  const session = createTypstReviewSession(connection.signal, () => now)
  const read = await run('read', { file: 'chapter.typ' })
  const prepared = await prepareReviewedTypstReplacement(owner, () => false, {
    file: 'chapter.typ', source: 'Agent suggestion.',
    expectedVersion: String(read.version), expectedSourceRevision: owner.sourceRevision!()
  }, new AbortController().signal)
  const { id } = session.remote.enqueue('chapter.typ', prepared)
  if (reason === 'expired') now = 600_000
  if (reason === 'revoked') connection.abort()
  if (reason === 'stale') owner.commit([{ path: '/workspace/chapter.typ', contents: 'Human revision.' }])
  await expect(session.owner.resolve(id, reason !== 'declined')).resolves.toBe(reason === 'declined' || reason === 'stale')
  const state = reason === 'stale' ? 'failed' : reason
  expect(session.remote.status(id)).toEqual(reason === 'revoked' ? null : { state })
  expect(session.owner.review()).toBeNull()
  expect(owner.snapshot().files['/workspace/chapter.typ'].contents)
    .toBe(reason === 'stale' ? 'Human revision.' : 'Original chapter')
  expect(persist).not.toHaveBeenCalled()
})
