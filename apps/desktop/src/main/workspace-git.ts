import type { BrowserWindow, IpcMain, IpcMainInvokeEvent } from 'electron'

import {
  WORKSPACE_GIT_CHANNELS,
  type WorkspaceGitAuthor,
  type WorkspaceGitChange,
  type WorkspaceGitDiff,
  type WorkspaceGitHistoryCursor,
  type WorkspaceGitMergeChoice,
  type WorkspaceGitPullPreview,
  type WorkspaceGitStatus
} from '@tylina/editor-host/workspace-git'
import { createNodeWorkspaceGitService, type NodeWorkspaceGitService } from '@tylina/node-runtime/git'
import { WORKSPACE_PERSISTENCE_CHANNELS } from '@tylina/editor-host/workspace-persistence'
import type { AuthorizedWorkspaceGitRoot, WorkspaceGitAccess } from './workspace-git-access'
import { createWorkspaceGitAccess } from './workspace-git-access'
import type { WorkspacePersistenceService } from './workspace-persistence/service'

export function setupWorkspaceGit(
  ipcMain: Pick<IpcMain, 'handle'>,
  persistenceService: WorkspacePersistenceService,
  getEditorWindow: () => Pick<BrowserWindow, 'isDestroyed' | 'webContents'> | null
): WorkspaceGitAccess {
  const access = createWorkspaceGitAccess(persistenceService)
  registerWorkspaceGitIpc(ipcMain, createNodeWorkspaceGitService(), {
    access,
    getEditorWindow
  })
  notifyWorkspaceGitRootChanged(access, getEditorWindow)
  return access
}

export function registerWorkspaceGitIpc(
  ipcMain: Pick<IpcMain, 'handle'>,
  service: NodeWorkspaceGitService,
  options: {
    access: WorkspaceGitAccess
    getEditorWindow(): Pick<BrowserWindow, 'isDestroyed' | 'webContents'> | null
  }
): void {
  const { access, getEditorWindow } = options
  const authorized = async (
    event: IpcMainInvokeEvent,
    requestedRootPath: unknown
  ): Promise<AuthorizedWorkspaceGitRoot> => {
    assertTrustedMainFrame(event, getEditorWindow)
    const root = await access.resolveRoot(requestedRootPath)
    if (!root) throw new Error('Git is available only for the currently opened workspace')
    return root
  }
  const notifyChanged = (event: IpcMainInvokeEvent, rootPath: string): void => {
    event.sender.send(WORKSPACE_GIT_CHANNELS.changed, rootPath)
  }

  ipcMain.handle(WORKSPACE_GIT_CHANNELS.status, async (event, input: unknown) => {
    const request = asObject(input)
    assertTrustedMainFrame(event, getEditorWindow)
    const root = await access.resolveRoot(request.rootPath)
    if (!root) {
      return {
        status: unavailableStatus(typeof request.rootPath === 'string' ? request.rootPath : ''),
        author: null
      }
    }
    const status = await service.status(root.realRootPath)
    const repoRootPath = status.repoRootPath === root.realRootPath
      ? root.workspaceRootPath
      : status.repoRootPath
    return {
      status: {
        ...status,
        rootPath: root.workspaceRootPath,
        ...(repoRootPath ? { repoRootPath } : {})
      },
      author: service.author()
    }
  })
  ipcMain.handle(WORKSPACE_GIT_CHANNELS.initialize, async (event, input: unknown) => {
    const request = asObject(input)
    const root = await authorized(event, request.rootPath)
    await access.runMutation(root, () => service.initialize(root.realRootPath))
    notifyChanged(event, root.workspaceRootPath)
  })
  ipcMain.handle(WORKSPACE_GIT_CHANNELS.stage, async (event, input: unknown) => {
    const request = asObject(input)
    const root = await authorized(event, request.rootPath)
    const revision = asRevision(request.revision)
    const changes = asChanges(request.changes)
    await access.runMutation(root, () => service.stage({ rootPath: root.realRootPath, revision, changes }))
    notifyChanged(event, root.workspaceRootPath)
  })
  ipcMain.handle(WORKSPACE_GIT_CHANNELS.unstage, async (event, input: unknown) => {
    const request = asObject(input)
    const root = await authorized(event, request.rootPath)
    const revision = asRevision(request.revision)
    const paths = asPaths(request.paths)
    await access.runMutation(root, () => service.unstage({ rootPath: root.realRootPath, revision, paths }))
    notifyChanged(event, root.workspaceRootPath)
  })
  ipcMain.handle(WORKSPACE_GIT_CHANNELS.commit, async (event, input: unknown) => {
    const request = asObject(input)
    const root = await authorized(event, request.rootPath)
    const revision = asRevision(request.revision)
    const message = asNonEmptyString(request.message, 'commit message')
    const author = asAuthor(request.author)
    await access.runMutation(root, () => service.commit({ rootPath: root.realRootPath, revision, message, author }))
    notifyChanged(event, root.workspaceRootPath)
  })
  ipcMain.handle(WORKSPACE_GIT_CHANNELS.push, async (event, input: unknown) => {
    const request = asObject(input)
    const root = await authorized(event, request.rootPath)
    try {
      await access.runMutation(root, () => service.push(root.realRootPath))
    } catch (error) {
      if (!isAbortError(error)) throw error
      notifyChanged(event, root.workspaceRootPath)
      return false
    }
    notifyChanged(event, root.workspaceRootPath)
    return true
  })
  ipcMain.handle(WORKSPACE_GIT_CHANNELS.preparePull, async (event, input: unknown) => {
    const request = asObject(input)
    const root = await authorized(event, request.rootPath)
    try {
      const preview = await access.runMutation(root, () => service.preparePull(root.realRootPath))
      notifyChanged(event, root.workspaceRootPath)
      return {
        completed: true,
        preview: preview ? { ...preview, rootPath: root.workspaceRootPath } : null
      } satisfies { completed: true; preview: WorkspaceGitPullPreview | null }
    } catch (error) {
      if (!isAbortError(error)) throw error
      notifyChanged(event, root.workspaceRootPath)
      return { completed: false, preview: null }
    }
  })
  ipcMain.handle(WORKSPACE_GIT_CHANNELS.pullDiff, async (event, input: unknown) => {
    const request = asObject(input)
    const root = await authorized(event, request.rootPath)
    const id = asNonEmptyString(request.id, 'pull preview')
    const path = asRawNonEmptyString(request.path, 'pull path')
    const side = request.side === undefined || request.side === 'local' || request.side === 'remote' || request.side === 'base'
      ? request.side
      : invalid('pull side')
    return service.pullDiff({ id, rootPath: root.realRootPath, path, ...(side ? { side } : {}) })
  })
  ipcMain.handle(WORKSPACE_GIT_CHANNELS.pullSnapshot, async (event, input: unknown) => {
    const request = asObject(input)
    const root = await authorized(event, request.rootPath)
    return service.pullSnapshot({
      id: asNonEmptyString(request.id, 'pull preview'),
      rootPath: root.realRootPath
    })
  })
  ipcMain.handle(WORKSPACE_GIT_CHANNELS.applyPull, async (event, input: unknown) => {
    const request = asObject(input)
    const root = await authorized(event, request.rootPath)
    const id = asNonEmptyString(request.id, 'pull preview')
    const choices = asPullChoices(request.choices)
    const author = asAuthorShape(request.author)
    try {
      await access.runMutation(root, () => service.applyPull({
        id, rootPath: root.realRootPath, choices, author
      }))
    } catch (error) {
      if (!isAbortError(error)) throw error
      notifyChanged(event, root.workspaceRootPath)
      return false
    }
    notifyChanged(event, root.workspaceRootPath)
    notifyWorkspaceFilesChanged(event, root.workspaceRootPath)
    return true
  })
  ipcMain.handle(WORKSPACE_GIT_CHANNELS.dismissPull, async (event, input: unknown) => {
    const request = asObject(input)
    const root = await authorized(event, request.rootPath)
    service.dismissPull({
      id: asNonEmptyString(request.id, 'pull preview'),
      rootPath: root.realRootPath
    })
  })
  ipcMain.handle(WORKSPACE_GIT_CHANNELS.cancel, async (event) => {
    assertTrustedMainFrame(event, getEditorWindow)
    service.cancel()
  })
  ipcMain.handle(WORKSPACE_GIT_CHANNELS.diff, async (event, input: unknown) => {
    const request = asObject(input)
    const root = await authorized(event, request.rootPath)
    const change = asChange(request.change)
    const area = request.area === 'staged' || request.area === 'unstaged'
      ? request.area
      : invalid('diff area')
    return service.diff({ rootPath: root.realRootPath, change, area })
  })
  ipcMain.handle(WORKSPACE_GIT_CHANNELS.historyList, async (event, input: unknown) => {
    const request = asObject(input)
    const root = await authorized(event, request.rootPath)
    return service.history.list({
      rootPath: root.realRootPath,
      ...(isHistoryCursor(request.cursor) ? { cursor: request.cursor } : {})
    })
  })
  ipcMain.handle(WORKSPACE_GIT_CHANNELS.historyRead, async (event, input: unknown) => {
    const request = asObject(input)
    const root = await authorized(event, request.rootPath)
    const oid = asNonEmptyString(request.oid, 'commit ID')
    return service.history.read({ rootPath: root.realRootPath, oid, ...asParent(request.parent) })
  })
  ipcMain.handle(WORKSPACE_GIT_CHANNELS.historyDiff, async (event, input: unknown) => {
    const request = asObject(input)
    const root = await authorized(event, request.rootPath)
    const oid = asNonEmptyString(request.oid, 'commit ID')
    const path = asRawNonEmptyString(request.path, 'file path')
    return service.history.diff({ rootPath: root.realRootPath, oid, path, ...asParent(request.parent) })
  })
  ipcMain.handle(WORKSPACE_GIT_CHANNELS.historyPathDiff, async (event, input: unknown) => {
    const request = asObject(input)
    const root = await authorized(event, request.rootPath)
    const oid = asNonEmptyString(request.oid, 'commit ID')
    const path = asRawNonEmptyString(request.path, 'file path')
    return service.history.pathDiff({
      rootPath: root.realRootPath,
      oid,
      path,
      ...asParent(request.parent)
    })
  })
  ipcMain.handle(WORKSPACE_GIT_CHANNELS.historySnapshot, async (event, input: unknown) => {
    const request = asObject(input)
    const root = await authorized(event, request.rootPath)
    const oid = asNonEmptyString(request.oid, 'commit ID')
    return service.history.snapshot({ rootPath: root.realRootPath, oid, ...asParent(request.parent) })
  })
  ipcMain.handle(WORKSPACE_GIT_CHANNELS.branches, async (event, input: unknown) => {
    const request = asObject(input)
    const root = await authorized(event, request.rootPath)
    const page = asPage(request.page)
    return service.branches(root.realRootPath, page)
  })
  ipcMain.handle(WORKSPACE_GIT_CHANNELS.openBranch, async (event, input: unknown) => {
    const request = asObject(input)
    const root = await authorized(event, request.rootPath)
    const branch = asNonEmptyString(request.branch, 'branch')
    await access.runMutation(root, () => service.openBranch(root.realRootPath, branch))
    notifyChanged(event, root.workspaceRootPath)
    notifyWorkspaceFilesChanged(event, root.workspaceRootPath)
  })
  ipcMain.handle(WORKSPACE_GIT_CHANNELS.createBranch, async (event, input: unknown) => {
    const request = asObject(input)
    const root = await authorized(event, request.rootPath)
    const name = asNonEmptyString(request.name, 'branch name')
    await access.runMutation(root, () => service.createBranch({ rootPath: root.realRootPath, name }))
    notifyChanged(event, root.workspaceRootPath)
  })
}

function unavailableStatus(rootPath: string): WorkspaceGitStatus {
  return {
    rootPath,
    availability: 'workspace-required',
    revision: -1,
    repository: false,
    branch: null,
    remote: null,
    head: null,
    staged: [],
    unstaged: [],
    commits: []
  }
}

function notifyWorkspaceFilesChanged(event: IpcMainInvokeEvent, rootPath: string): void {
  event.sender.send(WORKSPACE_PERSISTENCE_CHANNELS.workspaceFolderChanged, {
    rootPath,
    changedPaths: null
  })
}

export function notifyWorkspaceGitRootChanged(
  access: WorkspaceGitAccess,
  getEditorWindow: () => Pick<BrowserWindow, 'isDestroyed' | 'webContents'> | null
): () => void {
  return access.onWorkspaceChanged((previousRootPath) => {
    if (!previousRootPath) return
    const window = getEditorWindow()
    if (!window || window.isDestroyed() || window.webContents.isDestroyed()) return
    window.webContents.send(WORKSPACE_GIT_CHANNELS.changed, previousRootPath)
  })
}

function assertTrustedMainFrame(
  event: IpcMainInvokeEvent,
  getEditorWindow: () => Pick<BrowserWindow, 'isDestroyed' | 'webContents'> | null
): void {
  const window = getEditorWindow()
  if (
    !window || window.isDestroyed() || window.webContents.isDestroyed() ||
    event.sender !== window.webContents || event.sender.isDestroyed() ||
    event.senderFrame !== event.sender.mainFrame
  ) {
    throw new Error('Untrusted workspace Git IPC sender')
  }
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
}

function asRevision(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    return invalid('revision')
  }
  return value
}

function asPaths(value: unknown): string[] {
  if (!Array.isArray(value) || value.some((path) => typeof path !== 'string' || !path)) {
    return invalid('paths')
  }
  return value as string[]
}

function asChanges(value: unknown): WorkspaceGitChange[] {
  if (!Array.isArray(value)) return invalid('changes')
  return value.map(asChange)
}

function asChange(value: unknown): WorkspaceGitChange {
  const change = asObject(value)
  if (
    typeof change.path !== 'string' || !change.path ||
    (change.kind !== 'added' && change.kind !== 'modified' && change.kind !== 'deleted') ||
    (change.before !== null && typeof change.before !== 'string') ||
    (change.after !== null && typeof change.after !== 'string')
  ) return invalid('change')
  return {
    path: change.path,
    kind: change.kind,
    before: change.before,
    after: change.after
  }
}

function asAuthor(value: unknown): WorkspaceGitAuthor {
  const author = asObject(value)
  if (typeof author.name !== 'string' || !author.name.trim() ||
      typeof author.email !== 'string' || !author.email.trim()) return invalid('author')
  return { name: author.name.trim(), email: author.email.trim() }
}

function asAuthorShape(value: unknown): WorkspaceGitAuthor {
  const author = asObject(value)
  if (typeof author.name !== 'string' || typeof author.email !== 'string') return invalid('author')
  return { name: author.name, email: author.email }
}

function asPullChoices(value: unknown): Record<string, WorkspaceGitMergeChoice> {
  const input = asObject(value)
  const entries = Object.entries(input)
  if (entries.length > 100_000) return invalid('pull choices')
  const choices = Object.create(null) as Record<string, WorkspaceGitMergeChoice>
  for (const [path, choice] of entries) {
    if (!path) return invalid('pull choice path')
    if (choice === 'local' || choice === 'remote' || choice === 'base') choices[path] = choice
    else {
      const manual = asObject(choice)
      if (typeof manual.text !== 'string' || Buffer.byteLength(manual.text) > 2 * 1024 * 1024) {
        return invalid('pull choice')
      }
      choices[path] = { text: manual.text }
    }
  }
  return choices
}

function asNonEmptyString(value: unknown, name: string): string {
  if (typeof value !== 'string' || !value.trim()) return invalid(name)
  return value.trim()
}

function asRawNonEmptyString(value: unknown, name: string): string {
  if (typeof value !== 'string' || !value) return invalid(name)
  return value
}

function isHistoryCursor(value: unknown): value is WorkspaceGitHistoryCursor {
  const cursor = asObject(value)
  return typeof cursor.commit === 'string' && Boolean(cursor.commit) &&
    (cursor.page === undefined || (typeof cursor.page === 'number' && Number.isInteger(cursor.page) && cursor.page >= 0))
}

function asParent(value: unknown): { parent?: number } {
  if (value === undefined) return {}
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) return invalid('parent')
  return { parent: value }
}

function asPage(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    return invalid('branch page')
  }
  return value
}

function invalid(name: string): never {
  throw new Error(`Invalid workspace Git ${name}`)
}

function isAbortError(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'name' in error && error.name === 'AbortError')
}
