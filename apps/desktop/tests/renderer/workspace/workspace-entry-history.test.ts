import { expect, test, vi } from 'vitest'
import type { CanonicalFileOwner } from '@tylina/agent-tools/canonical-files'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { mergeMovedWorkspaceBaseline, prepareWorkspaceEntryHistory } from '../../../../../packages/editor/src/workspace/workspace-entry-history'
import { removeDeletedWorkspacePathFromRecord } from '../../../../../packages/editor/src/workspace/persistence-model'

const path = '/project/image.png', moved = '/project/renamed.png'
function record(): PersistedWorkspaceRecord {
  return { rootPath: '/project', mainFilePath: null, activeSourceFilePath: null, files: {},
    resources: { [path]: { path, kind: 'image' } }, filePaths: [path, '/project/unloaded.typ'], folders: ['/project/large'] }
}
function setup() {
  let workspace = record(), identity = 'first'
  const materialize = vi.fn(async (path: string) => {
    workspace = { ...workspace, resources: { ...workspace.resources, [path]: { path, kind: 'image', contentsBase64: '' } } }
  })
  const owner: CanonicalFileOwner = { snapshot: () => workspace, identity: () => identity, materialize,
    canEdit: () => true, commit() {}, persist: async () => true }
  return { owner, materialize, switchWorkspace: () => { identity = 'second' } }
}
test('file-tree operations admit only the selected file and reject unenumerable directories', async () => {
  const f = setup()
  await prepareWorkspaceEntryHistory(f.owner, { rootPath: '/project', path })
  expect(f.materialize).toHaveBeenCalledExactlyOnceWith(path)
  await prepareWorkspaceEntryHistory(f.owner, { rootPath: '/project', path })
  await expect(prepareWorkspaceEntryHistory(f.owner, { rootPath: '/project', path: '/project/large' })).rejects.toThrow('cannot enumerate')
  expect(f.materialize).toHaveBeenCalledTimes(1)
})

test('directory preparation discovers nested entries but never reads unrelated siblings', async () => {
  const f = setup(), root = '/project/large', nested = `${root}/nested`
  f.owner.snapshot().folders!.push(nested)
  f.owner.snapshot().filePaths!.push(`${nested}/data.bin`)
  const discover = vi.fn(async (path: string) => {
    if (path === '/project') f.owner.snapshot().entryModes = { [root]: 0o700 }
  })
  f.owner.discoverDirectory = discover
  await prepareWorkspaceEntryHistory(f.owner, { rootPath: '/project', path: root })
  expect(discover.mock.calls.map(([path]) => path)).toEqual(['/project', root, nested])
  expect(f.owner.snapshot().entryModes?.[root]).toBe(0o700)
  expect(f.materialize).toHaveBeenCalledExactlyOnceWith(`${nested}/data.bin`)
})

test('a failed directory read prevents content admission and any path mutation', async () => {
  const f = setup()
  f.owner.discoverDirectory = async () => { throw new Error('Directory unavailable') }
  await expect(prepareWorkspaceEntryHistory(f.owner, { rootPath: '/project', path: '/project/large' })).rejects.toThrow('Directory unavailable')
  expect(f.materialize).not.toHaveBeenCalled()
})
test('a workspace switch during admission prevents the pending file-tree operation', async () => {
  const f = setup()
  f.materialize.mockImplementationOnce(async () => { f.switchWorkspace() })
  await expect(prepareWorkspaceEntryHistory(f.owner, { rootPath: '/project', path })).rejects.toThrow('no longer open')
})
test('a metadata-only move receipt retains original bytes and maps the accepted source baseline', () => {
  const previous = record()
  previous.resources[path].contentsBase64 = ''
  const result = mergeMovedWorkspaceBaseline(previous, { ...record(), filePaths: [moved],
    resources: { [moved]: { path: moved, kind: 'image' } } }, { fromPath: path, toPath: moved })
  expect(result.resources[moved].contentsBase64).toBe('')
  expect(result.resources[path]).toBeUndefined()
  expect(result.filePaths).toEqual([moved, '/project/unloaded.typ'])
})

test('an explicit file-tree deletion removes a locally retained binary resource as well as its path index', () => {
  const current = record()
  current.resources[path].contentsBase64 = 'AP+A'
  const nextDisk = { ...current, resources: {}, filePaths: ['/project/unloaded.typ'] }
  const result = removeDeletedWorkspacePathFromRecord({ current, nextDisk, deletedPath: path })
  expect(result.resources).toEqual({})
  expect(result.filePaths).toEqual(['/project/unloaded.typ'])
})
