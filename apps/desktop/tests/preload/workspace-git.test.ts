import { expect, test, vi } from 'vitest'
import type { IpcRenderer } from 'electron'
import { WORKSPACE_GIT_CHANNELS } from '@tylina/editor-host/workspace-git'
import { createWorkspaceGitPreloadApi } from '../../src/preload/workspace-git'

vi.mock('electron', () => ({ ipcRenderer: {} }))

test('native Git push and cancellation stay behind the preload channels', async () => {
  const ipc = {
    invoke: vi.fn(async () => undefined),
    on: vi.fn(),
    removeListener: vi.fn()
  }
  const api = createWorkspaceGitPreloadApi(ipc as unknown as IpcRenderer)

  await api.push!('/workspace')
  expect(ipc.invoke).toHaveBeenCalledWith(WORKSPACE_GIT_CHANNELS.push, {
    rootPath: '/workspace'
  })

  api.cancel()
  await Promise.resolve()
  expect(ipc.invoke).toHaveBeenCalledWith(WORKSPACE_GIT_CHANNELS.cancel)
})
