import { expect, test, vi } from 'vitest'
import type { CanonicalFileOwner } from '@tylina/agent-tools/canonical-files'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { createEditorWorkspaceInspection } from '../../src/document-tools/workspace-inspection'

function setup() {
  let identity = 1
  let snapshot: PersistedWorkspaceRecord = { rootPath: '/drafts/test', mainFilePath: '/drafts/test/main.typ',
    activeSourceFilePath: '/drafts/test/main.typ', files: { '/drafts/test/main.typ': { path: '/drafts/test/main.typ', contents: 'Live source' } },
    resources: { '/drafts/test/image.png': { path: '/drafts/test/image.png', kind: 'image', contentsBase64: 'AA==' },
      '/drafts/test/unloaded.pdf': { path: '/drafts/test/unloaded.pdf', kind: 'other' } },
    filePaths: ['/drafts/test/main.typ', '/drafts/test/child.typ', '/drafts/test/image.png', '/drafts/test/unloaded.pdf'] }
  const materialize = vi.fn(async (path: string) => {
    snapshot = path.endsWith('.pdf')
      ? {
          ...snapshot,
          resources: {
            ...snapshot.resources,
            [path]: { path, kind: 'other', contentsBase64: 'AQID' }
          }
        }
      : {
          ...snapshot,
          files: {
            ...snapshot.files,
            [path]: { path, contents: 'Loaded source' }
          }
        }
  })
  const owner: CanonicalFileOwner = { snapshot: () => snapshot, identity: () => identity, materialize,
    sourceRevision: () => 9, discoverDirectory: vi.fn(), canEdit: () => true,
    commit: vi.fn(), persist: vi.fn() }
  return { owner, materialize, inspect: createEditorWorkspaceInspection(owner)!, changeLifetime: () => { identity++ } }
}

test('inspection transfers only canonical loaded bytes and materializes only the requested source', async () => {
  const { owner, materialize, inspect } = setup()
  const result = await inspect({
    kind: 'get-workspace-snapshot',
    mainFile: 'main.typ',
    sourceFile: 'child.typ',
    resourceFile: 'image.png'
  })
  expect(materialize).toHaveBeenCalledExactlyOnceWith('/drafts/test/child.typ', undefined)
  expect(result).toEqual({ mainFile: 'main.typ', sourceRevision: 9,
    files: { 'main.typ': 'Live source', 'child.typ': 'Loaded source' },
    resources: { 'image.png': { kind: 'image', contentsBase64: 'AA==' } }, sourceFileCount: 2, resourceFileCount: 2 })
  expect(owner.discoverDirectory).not.toHaveBeenCalled()
  expect(owner.persist).not.toHaveBeenCalled()
  expect(owner.commit).not.toHaveBeenCalled()
})

test('inspection materializes an explicitly requested binary resource without scanning', async () => {
  const { owner, materialize, inspect } = setup()
  const result = await inspect({
    kind: 'get-workspace-snapshot',
    mainFile: null,
    resourceFile: 'unloaded.pdf'
  })
  expect(materialize).toHaveBeenCalledExactlyOnceWith(
    '/drafts/test/unloaded.pdf',
    undefined
  )
  expect(result.resources['unloaded.pdf']).toEqual({
    kind: 'other',
    contentsBase64: 'AQID'
  })
  expect(owner.discoverDirectory).not.toHaveBeenCalled()
})

test('inspection cannot return old bytes after reopening the same workspace during a lazy read', async () => {
  const { materialize, inspect, changeLifetime } = setup()
  materialize.mockImplementationOnce(async () => { changeLifetime() })
  await expect(inspect({ kind: 'get-workspace-snapshot', mainFile: 'main.typ', sourceFile: 'child.typ' })).rejects.toThrow('no longer open')
})

test('cancelled inspection neither reads files nor returns a snapshot', async () => {
  const { materialize, inspect } = setup()
  await expect(inspect({ kind: 'get-workspace-snapshot', mainFile: 'main.typ' }, AbortSignal.abort(new Error('Cancelled inspection')))).rejects.toThrow('Cancelled inspection')
  expect(materialize).not.toHaveBeenCalled()
})
