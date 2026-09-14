import type {
  WorkspaceGitApi,
  WorkspaceGitAuthor,
  WorkspaceGitDiff,
  WorkspaceGitPullPreview,
  WorkspaceGitStatus
} from '@tylina/editor-host/workspace-git'
import { WORKSPACE_GIT_CHANNELS } from '@tylina/editor-host/workspace-git'
import { WORKSPACE_PERSISTENCE_CHANNELS } from '@tylina/editor-host/workspace-persistence'
import type { IpcRenderer, IpcRendererEvent } from 'electron'
import { invokeWorkspaceOperation } from './workspace-operation'

interface WorkspaceGitStatusResponse {
  status: WorkspaceGitStatus
  author: WorkspaceGitAuthor | null
}

export function createWorkspaceGitPreloadApi(
  ipcRenderer: Pick<IpcRenderer, 'invoke' | 'on' | 'removeListener'>
): WorkspaceGitApi {
  let author: WorkspaceGitAuthor | null = null
  const history: NonNullable<WorkspaceGitApi['history']> = {
    list(request, signal) {
      if (signal?.aborted) return Promise.reject(createAbortError())
      return invokeWorkspaceOperation(WORKSPACE_GIT_CHANNELS.historyList, request, ipcRenderer)
    },
    read(request, signal) {
      if (signal?.aborted) return Promise.reject(createAbortError())
      return invokeWorkspaceOperation(WORKSPACE_GIT_CHANNELS.historyRead, request, ipcRenderer)
    },
    diff(request, signal) {
      if (signal?.aborted) return Promise.reject(createAbortError())
      return invokeWorkspaceOperation(WORKSPACE_GIT_CHANNELS.historyDiff, request, ipcRenderer)
    },
    pathDiff(request, signal) {
      if (signal?.aborted) return Promise.reject(createAbortError())
      return invokeWorkspaceOperation(WORKSPACE_GIT_CHANNELS.historyPathDiff, request, ipcRenderer)
    },
    snapshot(request, signal) {
      if (signal?.aborted) return Promise.reject(createAbortError())
      return invokeWorkspaceOperation(WORKSPACE_GIT_CHANNELS.historySnapshot, request, ipcRenderer)
    }
  }
  return {
    localNative: true,
    history,
    onShow(handler) {
      const listener = (): void => handler()
      ipcRenderer.on(WORKSPACE_GIT_CHANNELS.show, listener)
      return () => ipcRenderer.removeListener(WORKSPACE_GIT_CHANNELS.show, listener)
    },
    onChange(handler) {
      const listener = (_event: IpcRendererEvent, value: unknown): void => {
        if (typeof value === 'string') handler(value)
      }
      const workspaceListener = (_event: IpcRendererEvent, value: unknown): void => {
        if (!value || typeof value !== 'object') return
        const event = value as { rootPath?: unknown }
        if (typeof event.rootPath === 'string') handler(event.rootPath)
      }
      ipcRenderer.on(WORKSPACE_GIT_CHANNELS.changed, listener)
      ipcRenderer.on(WORKSPACE_PERSISTENCE_CHANNELS.workspaceFolderChanged, workspaceListener)
      return () => {
        ipcRenderer.removeListener(WORKSPACE_GIT_CHANNELS.changed, listener)
        ipcRenderer.removeListener(WORKSPACE_PERSISTENCE_CHANNELS.workspaceFolderChanged, workspaceListener)
      }
    },
    async status(rootPath) {
      const response = await invokeWorkspaceOperation<WorkspaceGitStatusResponse>(
        WORKSPACE_GIT_CHANNELS.status,
        { rootPath },
        ipcRenderer
      )
      author = isAuthor(response?.author) ? response.author : null
      return response.status
    },
    initialize(rootPath) {
      return invokeWorkspaceOperation<void>(WORKSPACE_GIT_CHANNELS.initialize, { rootPath }, ipcRenderer)
    },
    stage(request) {
      return invokeWorkspaceOperation<void>(WORKSPACE_GIT_CHANNELS.stage, request, ipcRenderer)
    },
    unstage(request) {
      return invokeWorkspaceOperation<void>(WORKSPACE_GIT_CHANNELS.unstage, request, ipcRenderer)
    },
    commit(request) {
      return invokeWorkspaceOperation<void>(WORKSPACE_GIT_CHANNELS.commit, request, ipcRenderer)
    },
    push(rootPath) {
      return invokeCancellable(WORKSPACE_GIT_CHANNELS.push, { rootPath }, ipcRenderer)
    },
    async preparePull(rootPath) {
      const response = await invokeWorkspaceOperation<{
        completed: boolean
        preview: WorkspaceGitPullPreview | null
      }>(WORKSPACE_GIT_CHANNELS.preparePull, { rootPath }, ipcRenderer)
      if (!response.completed) throw createAbortError()
      return response.preview
    },
    pullDiff(request) {
      return invokeWorkspaceOperation(WORKSPACE_GIT_CHANNELS.pullDiff, request, ipcRenderer)
    },
    pullSnapshot(request) {
      return invokeWorkspaceOperation(WORKSPACE_GIT_CHANNELS.pullSnapshot, request, ipcRenderer)
    },
    applyPull(request) {
      return invokeCancellable(WORKSPACE_GIT_CHANNELS.applyPull, request, ipcRenderer)
    },
    dismissPull(request) {
      void ipcRenderer.invoke(WORKSPACE_GIT_CHANNELS.dismissPull, request).catch(() => undefined)
    },
    diff(request) {
      return invokeWorkspaceOperation<WorkspaceGitDiff>(WORKSPACE_GIT_CHANNELS.diff, request, ipcRenderer)
    },
    author() {
      return author
    },
    branches(rootPath, page) {
      return invokeWorkspaceOperation<{ names: string[]; more: boolean }>(WORKSPACE_GIT_CHANNELS.branches, { rootPath, page }, ipcRenderer)
    },
    openBranch(rootPath, branch) {
      return invokeWorkspaceOperation<void>(WORKSPACE_GIT_CHANNELS.openBranch, { rootPath, branch }, ipcRenderer)
    },
    createBranch(request) {
      return invokeWorkspaceOperation<void>(WORKSPACE_GIT_CHANNELS.createBranch, request, ipcRenderer)
    },
    cancel() {
      void ipcRenderer.invoke(WORKSPACE_GIT_CHANNELS.cancel).catch(() => undefined)
    }
  }
}

function isAuthor(value: unknown): value is WorkspaceGitAuthor {
  if (!value || typeof value !== 'object') return false
  const author = value as Partial<WorkspaceGitAuthor>
  return typeof author.name === 'string' && typeof author.email === 'string'
}

function createAbortError(): Error {
  const error = new Error('The operation was aborted')
  error.name = 'AbortError'
  return error
}

async function invokeCancellable(
  channel: string,
  request: unknown,
  ipcRenderer: Pick<IpcRenderer, 'invoke'>
): Promise<void> {
  const completed = await invokeWorkspaceOperation<boolean>(channel, request, ipcRenderer)
  if (!completed) throw createAbortError()
}
