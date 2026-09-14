import { expect, test, vi } from 'vitest'
import type { IpcRenderer } from 'electron'
import { WORKSPACE_GIT_CHANNELS } from '@tylina/editor-host/workspace-git'
import { createWorkspaceGitPreloadApi } from '../../src/preload/workspace-git'

vi.mock('electron', () => ({ ipcRenderer: {} }))

test('native Git remote operations and cancellation stay behind the preload channels', async () => {
  const preview = {
    id: 'pull-1', rootPath: '/workspace', remoteCommit: 'a'.repeat(40), mergeCommit: false,
    changes: [], conflicts: []
  }
  const ipc = {
    invoke: vi.fn(async (channel: string) => {
      if (channel === WORKSPACE_GIT_CHANNELS.push || channel === WORKSPACE_GIT_CHANNELS.applyPull) return true
      if (channel === WORKSPACE_GIT_CHANNELS.preparePull) return { completed: true, preview }
      return undefined
    }),
    on: vi.fn(),
    removeListener: vi.fn()
  }
  const api = createWorkspaceGitPreloadApi(ipc as unknown as IpcRenderer)

  await api.push!('/workspace')
  expect(ipc.invoke).toHaveBeenCalledWith(WORKSPACE_GIT_CHANNELS.push, {
    rootPath: '/workspace'
  })

  await expect(api.preparePull!('/workspace')).resolves.toEqual(preview)
  await api.pullDiff!({ id: 'pull-1', rootPath: '/workspace', path: 'main.typ', side: 'remote' })
  expect(ipc.invoke).toHaveBeenCalledWith(WORKSPACE_GIT_CHANNELS.pullDiff, {
    id: 'pull-1', rootPath: '/workspace', path: 'main.typ', side: 'remote'
  })
  await api.pullSnapshot!({ id: 'pull-1', rootPath: '/workspace' })
  expect(ipc.invoke).toHaveBeenCalledWith(WORKSPACE_GIT_CHANNELS.pullSnapshot, {
    id: 'pull-1', rootPath: '/workspace'
  })
  await api.history!.snapshot({ rootPath: '/workspace', oid: 'a'.repeat(40), parent: 1 })
  expect(ipc.invoke).toHaveBeenCalledWith(WORKSPACE_GIT_CHANNELS.historySnapshot, {
    rootPath: '/workspace', oid: 'a'.repeat(40), parent: 1
  })
  await api.history!.pathDiff({
    rootPath: '/workspace', oid: 'a'.repeat(40), parent: 0, path: 'main.typ'
  })
  expect(ipc.invoke).toHaveBeenCalledWith(WORKSPACE_GIT_CHANNELS.historyPathDiff, {
    rootPath: '/workspace', oid: 'a'.repeat(40), parent: 0, path: 'main.typ'
  })
  await api.applyPull!({
    id: 'pull-1', rootPath: '/workspace', choices: {}, author: { name: '', email: '' }
  })
  api.dismissPull!({ id: 'pull-1', rootPath: '/workspace' })
  await Promise.resolve()
  expect(ipc.invoke).toHaveBeenCalledWith(WORKSPACE_GIT_CHANNELS.dismissPull, {
    id: 'pull-1', rootPath: '/workspace'
  })

  api.cancel()
  await Promise.resolve()
  expect(ipc.invoke).toHaveBeenCalledWith(WORKSPACE_GIT_CHANNELS.cancel)
})

test('recreates AbortError semantics from cancelled main-process operations', async () => {
  const ipc = {
    invoke: vi.fn(async (channel: string) => channel === WORKSPACE_GIT_CHANNELS.preparePull
      ? { completed: false, preview: null }
      : false),
    on: vi.fn(),
    removeListener: vi.fn()
  }
  const api = createWorkspaceGitPreloadApi(ipc as unknown as IpcRenderer)

  await expect(api.push!('/workspace')).rejects.toMatchObject({ name: 'AbortError' })
  await expect(api.preparePull!('/workspace')).rejects.toMatchObject({ name: 'AbortError' })
})
