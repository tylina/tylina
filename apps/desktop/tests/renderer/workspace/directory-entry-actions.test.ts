import { expect, test, vi } from 'vitest'
import { createDirectoryEntryAction, type WorkspaceEntryOwner } from '../../../../../packages/editor/src/workspace/directory-entry-actions'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'

function setup() {
  let current: PersistedWorkspaceRecord = { rootPath: '/project', mainFilePath: '/project/tree/main.typ',
    activeSourceFilePath: '/project/tree/main.typ', folders: ['/project/tree', '/project/tree/empty', '/project/archive'],
    files: { '/project/tree/main.typ': { path: '/project/tree/main.typ', contents: '= Main' } },
    resources: { '/project/tree/data.bin': { path: '/project/tree/data.bin', kind: 'other', contentsBase64: 'AP+A' } } }
  let identity = 0
  const apply = vi.fn((next: PersistedWorkspaceRecord) => { current = next })
  const owner: WorkspaceEntryOwner = { identity: () => identity, snapshot: () => current,
    discoverDirectory: vi.fn(async () => {}), materialize: vi.fn(async () => {}),
    canEdit: () => true, commit: vi.fn(), persist: vi.fn(async () => true), applyEntrySnapshot: apply }
  return { owner, apply, run: createDirectoryEntryAction(owner), switch: () => { identity++ } }
}
test('renaming and moving a directory remaps main, resources and empty folders in one canonical commit', async () => {
  const f = setup()
  const persist = await f.run({ kind: 'rename', request: { rootPath: '/project', path: '/project/tree',
    currentMainFilePath: '/project/tree/main.typ', name: 'renamed' } })
  expect(f.apply).toHaveBeenCalledTimes(1)
  expect(f.owner.snapshot()).toMatchObject({ mainFilePath: '/project/renamed/main.typ',
    activeSourceFilePath: '/project/renamed/main.typ', resources: {
      '/project/renamed/data.bin': { contentsBase64: 'AP+A' }
    } })
  expect(f.owner.snapshot().folders).toContain('/project/renamed/empty')
  expect(f.owner.persist).not.toHaveBeenCalled()
  expect(await persist!()).toBe(true)
  await f.run({ kind: 'move', request: { rootPath: '/project', path: '/project/renamed',
    currentMainFilePath: '/project/renamed/main.typ', targetParentPath: '/project/archive' } })
  expect(f.owner.snapshot().mainFilePath).toBe('/project/archive/renamed/main.typ')
  expect(f.owner.snapshot().folders).toContain('/project/archive/renamed/empty')
})
test('deleting a directory containing main enters a mainless snapshot and preserves sibling folders', async () => {
  const f = setup()
  await f.run({ kind: 'delete', request: { rootPath: '/project', path: '/project/tree', currentMainFilePath: '/project/tree/main.typ' } })
  expect(f.owner.snapshot()).toMatchObject({ files: {}, resources: {}, mainFilePath: null,
    activeSourceFilePath: null, folders: ['/project/archive'] })
})
test.each(['archive', 'tree/inside', '../escape'])('invalid directory destination %s changes neither history nor disk', async name => {
  const f = setup()
  await expect(f.run({ kind: 'rename', request: { rootPath: '/project', path: '/project/tree',
    currentMainFilePath: '/project/tree/main.typ', name } })).rejects.toThrow()
  expect(f.apply).not.toHaveBeenCalled()
  expect(f.owner.persist).not.toHaveBeenCalled()
})
test('workspace lifetime changes during enumeration cannot commit a pending directory mutation', async () => {
  const f = setup()
  f.owner.discoverDirectory = async () => { f.switch() }
  await expect(f.run({ kind: 'delete', request: { rootPath: '/project', path: '/project/tree',
    currentMainFilePath: '/project/tree/main.typ' } })).rejects.toThrow('no longer open')
  expect(f.apply).not.toHaveBeenCalled()
})

test.each(['edit', 'switch', 'composition'])('a pending rename plan cannot commit after %s', async reason => {
  const f = setup()
  const before = f.owner.snapshot()
  const run = createDirectoryEntryAction(f.owner, async record => {
    if (reason === 'switch') f.switch()
    if (reason === 'composition') f.owner.canEdit = () => false
    if (reason === 'edit') {
      const latest = { ...record, files: { ...record.files,
        '/project/tree/main.typ': { path: '/project/tree/main.typ', contents: '= Later human edit' } } }
      f.owner.snapshot = () => latest
    }
    return record
  })
  await expect(run({ kind: 'rename', request: { rootPath: '/project', path: '/project/tree',
    currentMainFilePath: before.mainFilePath, name: 'renamed' } })).rejects.toThrow('workspace changed')
  expect(f.apply).not.toHaveBeenCalled()
  expect(f.owner.persist).not.toHaveBeenCalled()
})

test('a single file and its reference edits are committed before persistence together', async () => {
  const f = setup()
  const run = createDirectoryEntryAction(f.owner, async record => ({ ...record, files: { ...record.files,
    '/project/tree/main.typ': { path: '/project/tree/main.typ', contents: '= Planned source' } } }))
  const persist = await run({ kind: 'rename', request: { rootPath: '/project', path: '/project/tree/main.typ',
    currentMainFilePath: '/project/tree/main.typ', name: 'renamed.typ' } })
  expect(f.apply).toHaveBeenCalledTimes(1)
  expect(f.owner.snapshot().files['/project/tree/renamed.typ'].contents).toBe('= Planned source')
  expect(f.owner.snapshot().files['/project/tree/main.typ']).toBeUndefined()
  expect(f.owner.persist).not.toHaveBeenCalled()
  expect(await persist!()).toBe(true)
})
