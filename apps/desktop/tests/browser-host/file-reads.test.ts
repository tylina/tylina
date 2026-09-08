import { expect, test, vi } from 'vitest'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { createBrowserWorkspaceReads } from '../../../../packages/browser-host/src/workspace/file-reads'

function fixture() {
  const record: PersistedWorkspaceRecord = { rootPath: '/project', mainFilePath: null, activeSourceFilePath: null,
    files: { '/project/notes.txt': { path: '/project/notes.txt', contents: '\uFEFFNotes\r\n' } }, resources: {},
    filePaths: ['/project/notes.txt', '/project/chapter.typ', '/project/sub/deep.typ'], folders: ['/project/sub'] }
  const resolve = vi.fn(async (_root: string, paths: string[], signal?: AbortSignal) => {
    signal?.throwIfAborted()
    if (paths.includes('/project/chapter.typ')) record.files['/project/chapter.typ'] = { path: '/project/chapter.typ', contents: 'Chapter' }
    return []
  })
  const discover = vi.fn(async () => {})
  const lifetime = new AbortController()
  const api = createBrowserWorkspaceReads({ read: async () => record }, resolve, lifetime.signal, discover)
  return { api, record, resolve, discover, lifetime }
}

test('reads only the requested missing file; loaded bytes, absence and path containment are preserved', async () => {
  const { api, resolve } = fixture()
  const loaded = await api.readWorkspaceFile!({ rootPath: '/project', path: '/project/notes.txt' })
  expect(loaded?.bytes).toEqual(new TextEncoder().encode('\uFEFFNotes\r\n'))
  expect(resolve).not.toHaveBeenCalled()
  const chapter = await api.readWorkspaceFile!({ rootPath: '/project', path: '/project/chapter.typ' })
  expect(new TextDecoder().decode(chapter?.bytes)).toBe('Chapter')
  expect(resolve.mock.calls.map((call) => call[1])).toEqual([['/project/chapter.typ']])
  expect(await api.readWorkspaceFile!({ rootPath: '/project', path: '/project/new.typ' })).toBeNull()
  await expect(api.readWorkspaceFile!({ rootPath: '/project', path: '/other/private' })).rejects.toThrow('outside')
  expect(resolve).toHaveBeenCalledTimes(2)
})

test('directory listing resolves only direct metadata, never contents', async () => {
  const { api, resolve, discover } = fixture()
  const entries = await api.readWorkspaceDirectoryEntries!({ rootPath: '/project', path: '/project' })
  expect(entries.map(({ name, kind }) => ({ name, kind }))).toEqual([
    { name: 'sub', kind: 'directory' }, { name: 'notes.txt', kind: 'file' }, { name: 'chapter.typ', kind: 'file' }
  ])
  expect(discover.mock.calls).toHaveLength(1)
  expect(resolve).not.toHaveBeenCalled()
})

test('caller cancellation and host disposal stop reads before resolution', async () => {
  const { api, resolve, discover, lifetime } = fixture()
  const cancelled = AbortSignal.abort()
  await expect(api.readWorkspaceFile!({ rootPath: '/project', path: '/project/chapter.typ' }, cancelled)).rejects.toMatchObject({ name: 'AbortError' })
  lifetime.abort()
  await expect(api.readWorkspaceDirectoryEntries!({ rootPath: '/project', path: '/project' })).rejects.toMatchObject({ name: 'AbortError' })
  expect(resolve).not.toHaveBeenCalled()
  expect(discover).not.toHaveBeenCalled()
})
