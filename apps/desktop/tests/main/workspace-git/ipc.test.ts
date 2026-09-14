import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron'

import { registerWorkspaceGitIpc } from '../../../src/main/workspace-git'
import type { NodeWorkspaceGitService } from '@tylina/node-runtime/git'
import { createWorkspaceGitAccess } from '../../../src/main/workspace-git-access'
import type { WorkspacePersistenceService } from '../../../src/main/workspace-persistence/service'
import { WORKSPACE_GIT_CHANNELS, type WorkspaceGitStatus } from '@tylina/editor-host/workspace-git'

const temporaryRoots: string[] = []
afterEach(async () => {
  await Promise.all(temporaryRoots.splice(0).map((path) => rm(path, { recursive: true, force: true })))
})

describe('workspace Git IPC', () => {
  test('passes only the authorized active root to Node Git and rejects arbitrary roots/senders', async () => {
    const rootPath = await createWorkspace()
    const unauthorizedRoot = await createWorkspace()
    const handlers = await register({ rootPath })
    const request = { rootPath }

    const denied = await handlers.get(WORKSPACE_GIT_CHANNELS.status)!(invokeEvent(handlers.webContents) as never, {
      rootPath: unauthorizedRoot
    })
    expect(denied).toMatchObject({ status: { availability: 'workspace-required' } })
    await expect(handlers.get(WORKSPACE_GIT_CHANNELS.status)!(invokeEvent({}) as never, request))
      .rejects.toThrow('Untrusted workspace Git IPC sender')
    expect(handlers.service.status).not.toHaveBeenCalled()

    const response = await handlers.get(WORKSPACE_GIT_CHANNELS.status)!(invokeEvent(handlers.webContents) as never, request)
    expect(handlers.service.status).toHaveBeenCalledWith(await realpath(rootPath))
    expect(response).toMatchObject({ status: { rootPath, repoRootPath: rootPath }, author: { name: 'Tylina', email: 'dev@example.test' } })
  })

  test('rejects child-frame invocations and routes mutations with trusted root plus change notification', async () => {
    const rootPath = await createWorkspace()
    const handlers = await register({ rootPath })
    const sender = handlers.webContents
    const event = invokeEvent(sender)
    const change = { path: 'main.typ', kind: 'modified', before: '= A\n', after: '= B\n' } as const

    await expect(handlers.get(WORKSPACE_GIT_CHANNELS.stage)!(
      { ...event, senderFrame: {} } as never,
      { rootPath, revision: 3, changes: [change] }
    )).rejects.toThrow('Untrusted workspace Git IPC sender')
    await expect(handlers.get(WORKSPACE_GIT_CHANNELS.stage)!(event as never, {
      rootPath, revision: -1, changes: [change]
    })).rejects.toThrow('Invalid workspace Git revision')
    expect(handlers.service.stage).not.toHaveBeenCalled()

    await handlers.get(WORKSPACE_GIT_CHANNELS.stage)!(event as never, {
      rootPath, revision: 3, changes: [change]
    })
    expect(handlers.service.stage).toHaveBeenCalledWith({ rootPath: await realpath(rootPath), revision: 3, changes: [change] })
    expect(handlers.sent).toContainEqual([WORKSPACE_GIT_CHANNELS.changed, rootPath])

    await handlers.get(WORKSPACE_GIT_CHANNELS.push)!(event as never, { rootPath })
    expect(handlers.service.push).toHaveBeenCalledWith(await realpath(rootPath))
    await handlers.get(WORKSPACE_GIT_CHANNELS.cancel)!(event as never, undefined)
    expect(handlers.service.cancel).toHaveBeenCalledOnce()
  })

  test('treats a cancelled push as a refresh boundary instead of a renderer error', async () => {
    const rootPath = await createWorkspace()
    const handlers = await register({ rootPath })
    const cancelled = new Error('The operation was aborted')
    cancelled.name = 'AbortError'
    vi.mocked(handlers.service.push).mockRejectedValueOnce(cancelled)

    await expect(handlers.get(WORKSPACE_GIT_CHANNELS.push)!(
      invokeEvent(handlers.webContents) as never,
      { rootPath }
    )).resolves.toBeUndefined()
    expect(handlers.sent).toContainEqual([WORKSPACE_GIT_CHANNELS.changed, rootPath])
  })
})

async function register({ rootPath }: { rootPath: string }) {
  const routes = new Map<string, (event: IpcMainInvokeEvent, request: unknown) => Promise<unknown>>()
  const sent: unknown[][] = []
  const webContents = {
    mainFrame: {},
    isDestroyed: () => false,
    send: (...args: unknown[]) => { sent.push(args) }
  }
  const service: NodeWorkspaceGitService = {
    localNative: true,
    status: vi.fn(async (path) => status(path)),
    initialize: vi.fn(async () => undefined),
    stage: vi.fn(async () => undefined),
    unstage: vi.fn(async () => undefined),
    commit: vi.fn(async () => undefined),
    push: vi.fn(async () => undefined),
    cancel: vi.fn(),
    diff: vi.fn(async () => ({ path: 'main.typ', before: null, after: null })),
    branches: vi.fn(async () => ({ names: [], more: false })),
    openBranch: vi.fn(async () => undefined),
    createBranch: vi.fn(async () => undefined),
    author: vi.fn(() => ({ name: 'Tylina', email: 'dev@example.test' })),
    history: {
      list: vi.fn(async () => ({ commits: [], nextCursor: null })),
      read: vi.fn(async () => ({ commit: {} as never, parent: null, changes: [] })),
      diff: vi.fn(async () => ({ path: 'main.typ', before: null, after: null }))
    }
  }
  const access = createWorkspaceGitAccess({
    openWorkspaceFolder: vi.fn().mockResolvedValue({
      workspace: {
        rootPath,
        mainFilePath: null,
        rootAccess: 'filesystem',
        activeSourceFilePath: null,
        files: {},
        resources: {}
      },
      recentEntry: { kind: 'workspace', rootPath, mainFilePath: null, label: 'Test', updatedAt: 1 }
    })
  } as unknown as WorkspacePersistenceService)
  await access.service.openWorkspaceFolder()
  const window = { isDestroyed: () => false, webContents }
  registerWorkspaceGitIpc({
    handle(channel, handler) {
      routes.set(channel, handler)
      return this as never
    }
  }, service, { access, getEditorWindow: () => window as Pick<BrowserWindow, 'isDestroyed' | 'webContents'> })
  return { get: (channel: string) => routes.get(channel), sent, service, webContents }
}

function invokeEvent(sender: object) {
  return {
    sender,
    senderFrame: (sender as { mainFrame?: unknown }).mainFrame
  }
}

async function createWorkspace(): Promise<string> {
  const rootPath = await mkdtemp(join(tmpdir(), 'tylina-workspace-git-ipc-'))
  temporaryRoots.push(rootPath)
  return rootPath
}

function status(rootPath: string): WorkspaceGitStatus {
  return {
    rootPath,
    revision: 3,
    repository: true,
    branch: 'main',
    repoRootPath: rootPath,
    remote: null,
    head: null,
    staged: [],
    unstaged: [],
    commits: []
  }
}
