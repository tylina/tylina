// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test, vi } from 'vitest'
import type { PersistedWorkspaceRecord, WorkspacePersistenceApi } from '@tylina/editor-host/workspace-persistence'
import { useWorkspaceFolderWatch } from '../../../../../packages/editor/src/workspace/use-workspace-folder-watch'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

test('subscribes only admitted paths and does not restart watches for content edits', async () => {
  const setWorkspaceFolderWatch = vi.fn(async () => undefined)
  const api = { setWorkspaceFolderWatch } as unknown as WorkspacePersistenceApi
  const workspace: PersistedWorkspaceRecord = { rootPath: '/project', mainFilePath: null, activeSourceFilePath: '/project/notes.txt',
    filePaths: ['/project/unopened.typ'], files: { '/project/notes.txt': { path: '/project/notes.txt', contents: 'text' } },
    resources: { '/project/image.png': { path: '/project/image.png', kind: 'image' },
      '/project/empty.bin': { path: '/project/empty.bin', kind: 'data', contentsBase64: '' } } }
  function Harness({ record }: { record: PersistedWorkspaceRecord }) {
    useWorkspaceFolderWatch({ api, loaded: true, workspace: record, kind: 'workspace' })
    return null
  }
  const element = document.createElement('div'), root = createRoot(element)
  try {
    await act(async () => root.render(<Harness record={workspace} />))
    expect(setWorkspaceFolderWatch).toHaveBeenLastCalledWith('/project', ['/project/empty.bin', '/project/notes.txt'])
    await act(async () => root.render(<Harness record={{ ...workspace,
      files: { '/project/notes.txt': { path: '/project/notes.txt', contents: 'edited' } } }} />))
    expect(setWorkspaceFolderWatch).toHaveBeenCalledTimes(1)
    await act(async () => root.render(<Harness record={{ ...workspace, files: {} }} />))
    expect(setWorkspaceFolderWatch).toHaveBeenLastCalledWith('/project', ['/project/empty.bin'])
  } finally { await act(async () => root.unmount()) }
  expect(setWorkspaceFolderWatch).toHaveBeenLastCalledWith(null)
})
