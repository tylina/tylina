import { readWorkspaceFileContent, readWorkspaceDirectoryEntries } from './file-reader'
import { normalizeWorkspaceFolderRefreshRequest } from './refresh-request'
import type { IpcMain } from 'electron'
import { trashRecentContents } from './recent-entry-deletion'
import { lstat, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join, relative, resolve } from 'node:path'

import {
  WORKSPACE_PERSISTENCE_CHANNELS,
  type PersistedRecentEntry,
  type PersistedWorkspaceOpenResult,
  type PersistedWorkspaceRecord,
  type PersistedWorkspaceSession,
  type WorkspaceSessionSaveRequest,
  type WorkspaceFolderChangedEvent,
  type WorkspaceFolderRefreshRequest,
  type WorkspaceImportEntriesRequest,
  type WorkspaceMoveEntryRequest,
  type WorkspacePastedImageDiscardRequest,
  type WorkspacePastedImageWriteRequest,
  type WorkspaceRichPasteImagesImportRequest,
  type WorkspaceSaveAsRequest,
  type WorkspaceSaveRequest,
  type WorkspaceSessionSaveResult,
  type WorkspaceTextFileReadRequest,
  type WorkspacePathMove,
  type WorkspaceRecentEntryRenameRequest,
  type WorkspaceRecentEntryRenameResult,
  type WorkspaceRenameEntryResult,
  type WorkspaceCreateEntryRequest,
  type WorkspaceDeleteEntryRequest,
  type WorkspaceItemSelection,
  type WorkspacePathActionRequest,
  type WorkspacePersistenceApi,
  type WorkspaceRenameEntryRequest
} from '@tylina/editor-host/workspace-persistence'
import {
  createTypstSourceSummary,
  isNodeErrorCode,
  normalizeWorkspaceSessionSaveRequest,
  normalizeWorkspaceRecord,
  normalizeRecentEntry,
  parsePersistedWorkspaceRecent,
  parsePersistedWorkspaceSettings
} from './normalization'
import {
  createDraftDirectoryPath,
  createDraftIdFromRootPath,
  createPersistedWorkspaceSessionFromSplitFiles,
  createSplitWorkspacePersistenceState,
  isUntitledDraftRootPath,
  readPersistedDraftWorkspace,
  type RecoverPersistedWorkspace,
  writePersistedDraftFileIfCurrent
} from './drafts'
import {
  createWorkspaceFolderWatcher,
  type WorkspaceFolderWatcher
} from './watcher'
import { createWorkspaceWatchController } from './watch-controller'
import {
  importWorkspaceEntriesOnDisk,
  moveWorkspaceEntryOnDisk
} from './entry-transfers'
import { isPathInsideWorkspace, isSafeWorkspaceEntryName } from './path-boundary'
import { discardPastedWorkspaceImage, writePastedWorkspaceImage } from './pasted-image'
import { importRichPasteImages } from './rich-paste-images'
import {
  createElectronRichPasteImageFetcher,
  type RichPasteImageFetcher
} from './rich-paste-image-fetcher'
import {
  createWorkspaceRecordFromFolder,
  createWorkspaceRecordFromTypstFile
} from './workspace-record'
import { writeAtomicBufferFile, writeAtomicTextFile } from './atomic-file'
import { writeExternalWorkspaceChanges, writeWorkspaceAs } from './durability'
import { createWorkspaceDiskController } from './workspace-disk-controller'
import { openRecentWorkspaceEntry } from './recent-entry-opening'
import { requireWorkspacePathActionTarget } from './path-actions'
import { createDraftEntryActions } from './draft-entry-actions'

const WORKSPACE_SETTINGS_FILE_LIMIT_BYTES = 1024 * 1024
const WORKSPACE_RECENT_FILE_LIMIT_BYTES = 1024 * 1024
export interface WorkspacePersistenceServiceOptions {
  settingsFilePath: string
  recentFilePath: string
  draftsDirPath: string
  now?: () => number
  selectWorkspaceItem?: (
    options?: WorkspacePickerOptions
  ) => Promise<WorkspaceItemSelection | null>
  selectTypstFile?: (options?: WorkspacePickerOptions) => Promise<string | null>
  selectWorkspaceFolder?: (options?: WorkspacePickerOptions) => Promise<string | null>
  selectWorkspaceSaveFile?: (options?: WorkspaceSavePickerOptions) => Promise<string | null>
  revealPathInFinder?: (path: string) => Promise<void> | void
  showPathInfo?: (path: string) => Promise<void> | void
  openPath?: (path: string) => Promise<void> | void
  copyText?: (text: string) => Promise<void> | void
  trashPath?: (path: string) => Promise<void>
  deleteAppWorkspaceData?: (rootPath: string) => Promise<void>
  moveAppWorkspaceData?: (fromRootPath: string, toRootPath: string) => Promise<void>
  recoverWorkspace?: RecoverPersistedWorkspace
  createWorkspaceFolderWatcher?: (options: {
    rootPath: string
    onInvalidate: (changedPaths: string[] | null) => void
  }) => WorkspaceFolderWatcher
  fetchRichPasteImage?: RichPasteImageFetcher
}

export interface WorkspacePickerOptions {
  defaultPath?: string
}

export interface WorkspaceSavePickerOptions extends WorkspacePickerOptions {
  suggestedName: string
}

export interface WorkspacePersistenceService
  extends Omit<
    WorkspacePersistenceApi,
    'saveSession' | 'setWorkspaceFolderWatch' | 'onWorkspaceFolderChanged' | 'resolveDroppedFilePath'
  > {
  readWorkspaceDirectoryEntries: NonNullable<WorkspacePersistenceApi['readWorkspaceDirectoryEntries']>
  readWorkspaceFile: NonNullable<WorkspacePersistenceApi['readWorkspaceFile']>
  revealWorkspacePath: NonNullable<WorkspacePersistenceApi['revealWorkspacePath']>
  saveSession(
    request: WorkspaceSessionSaveRequest | PersistedWorkspaceSession
  ): Promise<WorkspaceSessionSaveResult>
  watchWorkspaceFolder(
    rootPath: string | null,
    onChanged: (event: WorkspaceFolderChangedEvent) => void
  ): Promise<void>
  dispose(): void
}

export function createWorkspacePersistenceService({
  settingsFilePath,
  recentFilePath,
  draftsDirPath,
  now = Date.now,
  selectWorkspaceItem = async () => null,
  selectTypstFile = async () => null,
  selectWorkspaceFolder = async () => null,
  selectWorkspaceSaveFile = async () => null,
  revealPathInFinder = async () => undefined,
  showPathInfo = revealPathInFinder,
  openPath = revealPathInFinder,
  copyText = async () => undefined,
  trashPath = async (path) => (await import('electron')).shell.trashItem(path),
  deleteAppWorkspaceData = async () => undefined,
  moveAppWorkspaceData = async () => undefined,
  recoverWorkspace = async () => null,
  createWorkspaceFolderWatcher: createFolderWatcher = createWorkspaceFolderWatcher,
  fetchRichPasteImage = createElectronRichPasteImageFetcher()
}: WorkspacePersistenceServiceOptions): WorkspacePersistenceService {
  let lastExternalWorkspacePickerDirectoryPath: string | null = null
  const workspaceWatchController = createWorkspaceWatchController({
    draftsDirPath,
    createFolderWatcher
  })
  const serviceDraftBaselines = new Map<string, PersistedWorkspaceRecord>()
  const draftEntries = createDraftEntryActions({ draftsDirPath,
    onSaved: workspace => serviceDraftBaselines.set(workspace.rootPath, workspace) })
  const workspaceDiskController = createWorkspaceDiskController(draftsDirPath)

  const createWorkspacePickerOptions = async (): Promise<WorkspacePickerOptions> => ({
    ...(lastExternalWorkspacePickerDirectoryPath
      ? { defaultPath: lastExternalWorkspacePickerDirectoryPath }
      : await createPersistedWorkspacePickerDefaultPath(recentFilePath))
  })

  async function renameRecentEntry(
    request: WorkspaceRecentEntryRenameRequest
  ): Promise<WorkspaceRecentEntryRenameResult | null> {
    const entry = normalizeRecentEntry(request.entry)
    if (!entry) {
      return null
    }

    const updatedAt = now()
    if (entry.kind === 'untitled') {
      const label = normalizeDraftLabel(request.name)
      return label
        ? { entry: { ...entry, label, updatedAt }, pathMove: null }
        : null
    }

    const sourcePath = resolve(entry.rootPath)
    const targetName =
      entry.kind === 'file'
        ? createRenamedTypstFileName(sourcePath, request.name)
        : isSafeWorkspaceEntryName(request.name)
          ? request.name
          : null
    if (!targetName) {
      return null
    }

    const targetPath = resolve(dirname(sourcePath), targetName)
    const nextEntry = createRenamedRecentEntry({
      entry,
      rootPath: targetPath,
      updatedAt
    })
    if (targetPath === sourcePath) {
      return { entry: nextEntry, pathMove: null }
    }

    await rename(sourcePath, targetPath)
    await moveAppWorkspaceData(sourcePath, targetPath).catch((error) => {
      console.error('Move workspace app data failed', error)
    })
    rememberExternalWorkspacePickerDirectoryPath(targetPath)
    return {
      entry: nextEntry,
      pathMove: { fromPath: sourcePath, toPath: targetPath }
    }
  }

  return {
    async loadSession() {
      try {
        const settings = parsePersistedWorkspaceSettings(
          await readUtf8FileWithinLimit(settingsFilePath, WORKSPACE_SETTINGS_FILE_LIMIT_BYTES)
        )
        const recent = parsePersistedWorkspaceRecent(
          await readUtf8FileWithinLimit(recentFilePath, WORKSPACE_RECENT_FILE_LIMIT_BYTES)
        )
        return await createPersistedWorkspaceSessionFromSplitFiles({
          settings,
          recent,
          draftsDirPath,
          recoverWorkspace
        })
      } catch (error) {
        if (isNodeErrorCode(error, 'ENOENT')) {
          return null
        }
        return null
      }
    },
    async saveSession(session) {
      const request = normalizeWorkspaceSessionSaveRequest(session)
      lastExternalWorkspacePickerDirectoryPath =
        createRecentWorkspacePickerDefaultPath(request.recentEntries) ??
        lastExternalWorkspacePickerDirectoryPath
      const splitState = createSplitWorkspacePersistenceState({
        request,
        draftsDirPath
      })
      await writeJsonFile(settingsFilePath, splitState.settings)
      await writeJsonFile(recentFilePath, splitState.recent)
      let saveResult: WorkspaceSessionSaveResult = { status: 'metadata-only' }
      for (const draft of splitState.drafts) {
        const workspace = request.draftWorkspace
        if (!workspace) continue
        const result = await writePersistedDraftFileIfCurrent({
          draft,
          workspace,
          baseline: request.draftBaseline ?? null,
          serviceBaseline: serviceDraftBaselines.get(workspace.rootPath)
        })
        if (result.status === 'conflict') {
          workspaceWatchController.invalidate(workspace.rootPath)
          saveResult = { status: 'conflict', rootPath: workspace.rootPath }
        } else {
          serviceDraftBaselines.set(workspace.rootPath, workspace)
          saveResult = { status: 'saved', workspace }
        }
      }
      return saveResult
    },
    async saveWorkspace(request) {
      const workspace = normalizeWorkspaceRecord(request.workspace)
      const baseline = normalizeWorkspaceRecord(request.baseline)
      if (!workspace || !baseline) {
        throw new Error('Invalid workspace save request')
      }
      return writeExternalWorkspaceChanges({ workspace, baseline, scope: request.scope })
    },
    async saveWorkspaceAs(request) {
      const workspace = normalizeWorkspaceRecord(request.workspace)
      if (!workspace) {
        throw new Error('Invalid Save As workspace')
      }
      const destinationPath = await selectWorkspaceSaveFile({
        ...(await createWorkspacePickerOptions()),
        suggestedName: request.suggestedName
      })
      if (!destinationPath) {
        return { status: 'cancelled' }
      }
      rememberExternalWorkspacePickerDirectoryPath(destinationPath)
      const saved = await writeWorkspaceAs({
        workspace,
        destinationPath,
        now: now()
      })
      if (saved.status === 'conflict') {
        return saved
      }
      if (!saved.result) {
        throw new Error('Save As completed without an open result')
      }
      if (isUntitledDraftRootPath(workspace.rootPath)) {
        await moveAppWorkspaceData(workspace.rootPath, saved.result.workspace.rootPath).catch(
          (error) => console.error('Move draft history after Save As failed', error)
        )
      }
      return { status: 'saved', result: saved.result }
    },
    async openWorkspaceItem() {
      const selection = await selectWorkspaceItem(await createWorkspacePickerOptions())
      if (!selection) {
        return null
      }

      rememberExternalWorkspacePickerDirectoryPath(selection.path)
      return selection.kind === 'workspace'
        ? openWorkspaceFolderPath(selection.path, now)
        : openTypstFilePath(selection.path, now)
    },
    async openTypstFile() {
      const filePath = await selectTypstFile(await createWorkspacePickerOptions())
      if (filePath) {
        rememberExternalWorkspacePickerDirectoryPath(filePath)
      }
      return filePath ? openTypstFilePath(filePath, now) : null
    },
    async openTypstPath(filePath) {
      return openTypstFilePath(resolve(filePath), now)
    },
    async openWorkspaceFolder() {
      const folderPath = await selectWorkspaceFolder(await createWorkspacePickerOptions())
      if (folderPath) {
        rememberExternalWorkspacePickerDirectoryPath(folderPath)
      }
      return folderPath ? openWorkspaceFolderPath(folderPath, now) : null
    },
    async openRecentEntry(entry) {
      const normalizedEntry = normalizeRecentEntry(entry)
      if (!normalizedEntry) return null
      const result = await openRecentWorkspaceEntry({
        entry: normalizedEntry,
        draftsDirPath,
        recoverWorkspace,
        updatedAt: now()
      })
      if (result && normalizedEntry.kind !== 'untitled') {
        rememberExternalWorkspacePickerDirectoryPath(normalizedEntry.rootPath)
      }
      return result
    },
    async deleteRecentEntry(entry, options) {
      const normalizedEntry = normalizeRecentEntry(entry)
      if (!normalizedEntry) throw new Error('Invalid workspace entry')
      if (normalizedEntry.kind !== 'untitled') {
        if (options?.deleteContents) {
          await trashRecentContents(normalizedEntry, recentFilePath, trashPath)
          await deleteAppWorkspaceData(normalizedEntry.rootPath)
        }
        return
      }

      const draftPath = createDraftDirectoryPath(draftsDirPath, createDraftIdFromRootPath(normalizedEntry.rootPath))
      if (options?.deleteContents) {
        try { await lstat(draftPath); await trashPath(draftPath) }
        catch (error) { if (!isNodeErrorCode(error, 'ENOENT')) throw error }
      } else await rm(draftPath, { recursive: true, force: true })
      serviceDraftBaselines.delete(normalizedEntry.rootPath)
      await deleteAppWorkspaceData(normalizedEntry.rootPath).catch((error) => {
        console.error('Delete workspace app data failed', error)
      })
    },
    async renameRecentEntry(request) {
      return renameRecentEntry(request)
    },
    async createWorkspaceEntry(request) {
      if (isUntitledDraftRootPath(request.rootPath)) return draftEntries.createWorkspaceEntry(request)
      return mutateWorkspaceFolder(request, async ({ rootPath, currentMainFilePath }) => {
        const targetPath = createWorkspaceChildPath({
          rootPath,
          parentPath: request.parentPath,
          name: request.name
        })
        if (!targetPath) {
          return null
        }

        if (request.kind === 'folder') {
          await mkdir(targetPath, { recursive: false })
        } else {
          await mkdir(dirname(targetPath), { recursive: true })
          await writeFile(targetPath, '', { encoding: 'utf8', flag: 'wx' })
        }

        return {
          rootPath,
          preferredMainFilePath: currentMainFilePath
        }
      })
    },
    async renameWorkspaceEntry(
      request
    ): Promise<WorkspaceRenameEntryResult | null> {
      if (isUntitledDraftRootPath(request.rootPath)) return draftEntries.renameWorkspaceEntry(request)
      let pathMove: WorkspacePathMove | null = null
      const workspace = await mutateWorkspaceFolder(request, async ({
        rootPath,
        currentMainFilePath
      }) => {
        const sourcePath = createWorkspaceExistingEntryPath({
          rootPath,
          path: request.path,
          allowRoot: false
        })
        if (!sourcePath) {
          return null
        }

        const targetPath = createWorkspaceChildPath({
          rootPath,
          parentPath: dirname(sourcePath),
          name: request.name
        })
        if (!targetPath) {
          return null
        }

        const [sourceStats, targetStats] = await Promise.all([
          lstat(sourcePath).catch(() => null),
          lstat(targetPath).catch(() => null)
        ])
        if (
          !sourceStats ||
          sourcePath === targetPath ||
          (targetStats &&
            (sourceStats.dev !== targetStats.dev || sourceStats.ino !== targetStats.ino))
        ) {
          return null
        }

        await rename(sourcePath, targetPath)
        pathMove = { fromPath: sourcePath, toPath: targetPath }
        const movedMainFilePath = currentMainFilePath
          ? createMovedWorkspacePath({
              fromPath: sourcePath,
              toPath: targetPath,
              path: currentMainFilePath
            })
          : null
        return {
          rootPath,
          preferredMainFilePath: movedMainFilePath ?? currentMainFilePath
        }
      })
      return workspace && pathMove ? { workspace, pathMove } : null
    },
    async moveWorkspaceEntry(request): Promise<WorkspaceRenameEntryResult | null> {
      if (isUntitledDraftRootPath(request.rootPath)) return draftEntries.moveWorkspaceEntry(request)
      let pathMove: WorkspacePathMove | null = null
      const workspace = await mutateWorkspaceFolder(request, async ({
        rootPath,
        currentMainFilePath
      }) => {
        pathMove = await moveWorkspaceEntryOnDisk({
          rootPath,
          sourcePath: request.path,
          targetParentPath: request.targetParentPath
        })
        if (!pathMove) {
          return null
        }

        const movedMainFilePath = currentMainFilePath
          ? createMovedWorkspacePath({ ...pathMove, path: currentMainFilePath })
          : null
        return {
          rootPath,
          preferredMainFilePath: movedMainFilePath ?? currentMainFilePath
        }
      })
      return workspace && pathMove ? { workspace, pathMove } : null
    },
    async importWorkspaceEntries(request) {
      return mutateWorkspaceFolder(request, async ({ rootPath, currentMainFilePath }) => {
        const imported = await importWorkspaceEntriesOnDisk({
          rootPath,
          sourcePaths: request.sourcePaths,
          targetParentPath: request.targetParentPath
        })
        return imported
          ? { rootPath, preferredMainFilePath: currentMainFilePath }
          : null
      })
    },
    async writePastedWorkspaceImage(request) {
      return writePastedWorkspaceImage({ request, draftsDirPath })
    },
    async importRichPasteImages(request) {
      return importRichPasteImages({
        request,
        draftsDirPath,
        fetchImage: fetchRichPasteImage
      })
    },
    async discardPastedWorkspaceImage(request) {
      await discardPastedWorkspaceImage({ request, draftsDirPath })
    },
    async deleteWorkspaceEntry(request) {
      if (isUntitledDraftRootPath(request.rootPath)) return draftEntries.deleteWorkspaceEntry(request)
      return mutateWorkspaceFolder(request, async ({ rootPath, currentMainFilePath }) => {
        const targetPath = createWorkspaceExistingEntryPath({
          rootPath,
          path: request.path,
          allowRoot: false
        })
        if (!targetPath) {
          return null
        }

        await rm(targetPath, { recursive: true, force: true })
        const deletesMainFile =
          currentMainFilePath !== null &&
          isWorkspacePath({ rootPath: targetPath, path: currentMainFilePath, allowRoot: true })
        return {
          rootPath,
          preferredMainFilePath: deletesMainFile ? null : currentMainFilePath
        }
      })
    },
    async revealWorkspacePath(request) {
      await revealPathInFinder(requireWorkspacePathActionTarget({ request, draftsDirPath }))
    },
    async showWorkspacePathInfo(request) {
      await showPathInfo(requireWorkspacePathActionTarget({ request, draftsDirPath }))
    },
    async openWorkspacePath(request) {
      await openPath(requireWorkspacePathActionTarget({ request, draftsDirPath }))
    },
    async copyWorkspacePath(request) {
      await copyText(requireWorkspacePathActionTarget({ request, draftsDirPath }))
    },
    async copyWorkspaceText(text) {
      await copyText(text)
    },
    async refreshWorkspaceFolder(request) {
      return workspaceDiskController.refresh(request)
    },
    async restoreWorkspaceMainFile(request) {
      return workspaceDiskController.restore(request)
    },
    readWorkspaceDirectoryEntries: (request) => readWorkspaceDirectoryEntries(request, draftsDirPath),
    readWorkspaceFile: (request) => readWorkspaceFileContent(request, draftsDirPath),
    async readWorkspaceTextFile(request) {
      return workspaceDiskController.readText(request)
    },
    async watchWorkspaceFolder(rootPath, onChanged) {
      await workspaceWatchController.watch(rootPath, onChanged)
    },
    dispose() {
      workspaceWatchController.dispose()
      serviceDraftBaselines.clear()
    }
  }

  function rememberExternalWorkspacePickerDirectoryPath(path: string): void {
    lastExternalWorkspacePickerDirectoryPath = dirname(path)
  }
}

async function mutateWorkspaceFolder(
  request:
    | WorkspaceCreateEntryRequest
    | WorkspaceRenameEntryRequest
    | WorkspaceDeleteEntryRequest
    | WorkspaceMoveEntryRequest
    | WorkspaceImportEntriesRequest,
  mutate: (context: {
    rootPath: string
    currentMainFilePath: string | null
  }) => Promise<{ rootPath: string; preferredMainFilePath: string | null } | null>
): Promise<PersistedWorkspaceRecord | null> {
  const rootPath = createWorkspaceExistingEntryPath({
    rootPath: request.rootPath,
    path: request.rootPath,
    allowRoot: true
  })
  if (!rootPath) {
    return null
  }

  try {
    const result = await mutate({
      rootPath,
      currentMainFilePath: request.currentMainFilePath
    })
    return result
      ? createWorkspaceRecordFromFolder(result.rootPath, result.preferredMainFilePath)
      : null
  } catch {
    return null
  }
}

async function createPersistedWorkspacePickerDefaultPath(
  recentFilePath: string
): Promise<WorkspacePickerOptions> {
  try {
    const recent = parsePersistedWorkspaceRecent(
      await readUtf8FileWithinLimit(recentFilePath, WORKSPACE_RECENT_FILE_LIMIT_BYTES)
    )
    const defaultPath = createRecentWorkspacePickerDefaultPath(recent.recentEntries)
    return defaultPath ? { defaultPath } : {}
  } catch {
    return {}
  }
}

function createRecentWorkspacePickerDefaultPath(
  recentEntries: PersistedRecentEntry[]
): string | null {
  return (
    [...recentEntries]
      .sort((left, right) => right.updatedAt - left.updatedAt)
      .map(createRecentEntryWorkspacePickerDefaultPath)
      .find((path): path is string => Boolean(path)) ?? null
  )
}

function createRecentEntryWorkspacePickerDefaultPath(
  entry: PersistedRecentEntry
): string | null {
  if (entry.kind === 'untitled') {
    return null
  }

  return dirname(entry.rootPath)
}

export function registerWorkspacePersistenceIpc(
  ipcMain: Pick<IpcMain, 'handle'>,
  service: WorkspacePersistenceService
): void {
  ipcMain.handle(WORKSPACE_PERSISTENCE_CHANNELS.loadSession, () => service.loadSession())
  ipcMain.handle(WORKSPACE_PERSISTENCE_CHANNELS.saveSession, (_event, session: unknown) =>
    service.saveSession(session as WorkspaceSessionSaveRequest)
  )
  ipcMain.handle(WORKSPACE_PERSISTENCE_CHANNELS.saveWorkspace, (_event, request: unknown) =>
    service.saveWorkspace(request as WorkspaceSaveRequest)
  )
  ipcMain.handle(WORKSPACE_PERSISTENCE_CHANNELS.saveWorkspaceAs, (_event, request: unknown) =>
    service.saveWorkspaceAs(request as WorkspaceSaveAsRequest)
  )
  ipcMain.handle(WORKSPACE_PERSISTENCE_CHANNELS.openWorkspaceItem, () =>
    service.openWorkspaceItem()
  )
  ipcMain.handle(WORKSPACE_PERSISTENCE_CHANNELS.openTypstFile, () => service.openTypstFile())
  ipcMain.handle(WORKSPACE_PERSISTENCE_CHANNELS.openTypstPath, (_event, path: unknown) =>
    typeof path === 'string' ? service.openTypstPath(path) : null
  )
  ipcMain.handle(WORKSPACE_PERSISTENCE_CHANNELS.openWorkspaceFolder, () =>
    service.openWorkspaceFolder()
  )
  ipcMain.handle(WORKSPACE_PERSISTENCE_CHANNELS.openRecentEntry, (_event, entry: unknown) =>
    service.openRecentEntry(entry as PersistedRecentEntry)
  )
  ipcMain.handle(WORKSPACE_PERSISTENCE_CHANNELS.deleteRecentEntry, (_event, entry: unknown, options?: { deleteContents: boolean }) =>
    service.deleteRecentEntry(entry as PersistedRecentEntry, options)
  )
  ipcMain.handle(WORKSPACE_PERSISTENCE_CHANNELS.renameRecentEntry, (_event, request: unknown) =>
    service.renameRecentEntry(request as WorkspaceRecentEntryRenameRequest)
  )
  ipcMain.handle(WORKSPACE_PERSISTENCE_CHANNELS.createWorkspaceEntry, (_event, request: unknown) =>
    service.createWorkspaceEntry(request as WorkspaceCreateEntryRequest)
  )
  ipcMain.handle(WORKSPACE_PERSISTENCE_CHANNELS.renameWorkspaceEntry, (_event, request: unknown) =>
    service.renameWorkspaceEntry(request as WorkspaceRenameEntryRequest)
  )
  ipcMain.handle(WORKSPACE_PERSISTENCE_CHANNELS.moveWorkspaceEntry, (_event, request: unknown) =>
    service.moveWorkspaceEntry(request as WorkspaceMoveEntryRequest)
  )
  ipcMain.handle(
    WORKSPACE_PERSISTENCE_CHANNELS.importWorkspaceEntries,
    (_event, request: unknown) =>
      service.importWorkspaceEntries(request as WorkspaceImportEntriesRequest)
  )
  ipcMain.handle(
    WORKSPACE_PERSISTENCE_CHANNELS.writePastedWorkspaceImage,
    (_event, request: unknown) =>
      service.writePastedWorkspaceImage(request as WorkspacePastedImageWriteRequest)
  )
  ipcMain.handle(
    WORKSPACE_PERSISTENCE_CHANNELS.importRichPasteImages,
    (_event, request: unknown) =>
      service.importRichPasteImages(request as WorkspaceRichPasteImagesImportRequest)
  )
  ipcMain.handle(
    WORKSPACE_PERSISTENCE_CHANNELS.discardPastedWorkspaceImage,
    (_event, request: unknown) =>
      service.discardPastedWorkspaceImage(request as WorkspacePastedImageDiscardRequest)
  )
  ipcMain.handle(WORKSPACE_PERSISTENCE_CHANNELS.deleteWorkspaceEntry, (_event, request: unknown) =>
    service.deleteWorkspaceEntry(request as WorkspaceDeleteEntryRequest)
  )
  ipcMain.handle(WORKSPACE_PERSISTENCE_CHANNELS.revealWorkspacePath, (_event, request: unknown) =>
    service.revealWorkspacePath(requireWorkspacePathActionRequest(request))
  )
  ipcMain.handle(WORKSPACE_PERSISTENCE_CHANNELS.showWorkspacePathInfo, (_event, request: unknown) =>
    service.showWorkspacePathInfo(requireWorkspacePathActionRequest(request))
  )
  ipcMain.handle(WORKSPACE_PERSISTENCE_CHANNELS.openWorkspacePath, (_event, request: unknown) =>
    service.openWorkspacePath(requireWorkspacePathActionRequest(request))
  )
  ipcMain.handle(WORKSPACE_PERSISTENCE_CHANNELS.copyWorkspacePath, (_event, request: unknown) =>
    service.copyWorkspacePath(requireWorkspacePathActionRequest(request))
  )
  ipcMain.handle(WORKSPACE_PERSISTENCE_CHANNELS.copyWorkspaceText, (_event, text: unknown) =>
    service.copyWorkspaceText(typeof text === 'string' ? text : '')
  )
  ipcMain.handle(
    WORKSPACE_PERSISTENCE_CHANNELS.refreshWorkspaceFolder,
    (_event, request: unknown) =>
      service.refreshWorkspaceFolder(normalizeWorkspaceFolderRefreshRequest(request))
  )
  ipcMain.handle(
    WORKSPACE_PERSISTENCE_CHANNELS.restoreWorkspaceMainFile,
    (_event, request: unknown) =>
      service.restoreWorkspaceMainFile(request as WorkspaceSaveRequest)
  )
  ipcMain.handle(
    WORKSPACE_PERSISTENCE_CHANNELS.readWorkspaceDirectoryEntries,
    (_event, request: unknown) => service.readWorkspaceDirectoryEntries(request as WorkspacePathActionRequest)
  )
  ipcMain.handle(
    WORKSPACE_PERSISTENCE_CHANNELS.readWorkspaceFile,
    (_event, request: unknown) => service.readWorkspaceFile(request as WorkspacePathActionRequest)
  )
  ipcMain.handle(
    WORKSPACE_PERSISTENCE_CHANNELS.readWorkspaceTextFile,
    (_event, request: unknown) =>
      service.readWorkspaceTextFile(request as WorkspaceTextFileReadRequest)
  )
  ipcMain.handle(
    WORKSPACE_PERSISTENCE_CHANNELS.setWorkspaceFolderWatch,
    (event, rootPath: unknown) =>
      service.watchWorkspaceFolder(typeof rootPath === 'string' ? rootPath : null, (change) => {
        if (!event.sender.isDestroyed()) {
          event.sender.send(WORKSPACE_PERSISTENCE_CHANNELS.workspaceFolderChanged, change)
        }
      })
  )
}

function requireWorkspacePathActionRequest(value: unknown): WorkspacePathActionRequest {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('rootPath' in value) ||
    typeof value.rootPath !== 'string' ||
    !('path' in value) ||
    typeof value.path !== 'string'
  ) {
    throw new Error('Invalid workspace path action request')
  }
  return { rootPath: value.rootPath, path: value.path }
}


async function openTypstFilePath(
  filePath: string,
  now: () => number
): Promise<PersistedWorkspaceOpenResult | null> {
  if (extname(filePath).toLowerCase() !== '.typ') {
    return null
  }

  const workspace = await createWorkspaceRecordFromTypstFile(filePath)
  if (!workspace) {
    return null
  }

  return {
    workspace,
    recentEntry: {
      kind: 'file',
      rootPath: filePath,
      mainFilePath: filePath,
      label: basename(filePath),
      contentSummary: createTypstSourceSummary(workspace.files[filePath]?.contents),
      updatedAt: now()
    }
  }
}

async function openWorkspaceFolderPath(
  folderPath: string,
  now: () => number
): Promise<PersistedWorkspaceOpenResult | null> {
  const workspace = await createWorkspaceRecordFromFolder(folderPath, null)
  if (!workspace) {
    return null
  }

  return {
    workspace,
    recentEntry: {
      kind: 'workspace',
      rootPath: folderPath,
      mainFilePath: null,
      label: basename(folderPath),
      contentSummary: null,
      updatedAt: now()
    }
  }
}

async function writeJsonFile(path: string, value: unknown): Promise<void> {
  await writeAtomicTextFile(path, `${JSON.stringify(value, null, 2)}\n`)
}

async function readUtf8FileWithinLimit(path: string, maxBytes: number): Promise<string> {
  if ((await stat(path)).size > maxBytes) {
    throw new Error(`Tylina metadata file exceeds ${maxBytes} bytes`)
  }
  return readFile(path, 'utf8')
}

function createWorkspaceChildPath({
  rootPath,
  parentPath,
  name
}: {
  rootPath: string
  parentPath: string
  name: string
}): string | null {
  if (!isSafeWorkspaceEntryName(name)) {
    return null
  }

  const normalizedParentPath = createWorkspaceExistingEntryPath({
    rootPath,
    path: parentPath,
    allowRoot: true
  })
  if (!normalizedParentPath) {
    return null
  }

  const childPath = resolve(normalizedParentPath, name)
  return isWorkspacePath({ rootPath, path: childPath, allowRoot: false }) ? childPath : null
}

function createWorkspaceExistingEntryPath({
  rootPath,
  path,
  allowRoot
}: {
  rootPath: string
  path: string
  allowRoot: boolean
}): string | null {
  const normalizedPath = resolve(path)
  return isWorkspacePath({ rootPath, path: normalizedPath, allowRoot }) ? normalizedPath : null
}

function isWorkspacePath({
  rootPath,
  path,
  allowRoot
}: {
  rootPath: string
  path: string
  allowRoot: boolean
}): boolean {
  return isPathInsideWorkspace({ rootPath, path, allowRoot })
}

function createMovedWorkspacePath({
  fromPath,
  toPath,
  path
}: {
  fromPath: string
  toPath: string
  path: string
}): string | null {
  const normalizedFromPath = resolve(fromPath)
  const normalizedPath = resolve(path)
  if (normalizedPath === normalizedFromPath) {
    return resolve(toPath)
  }

  if (!isWorkspacePath({ rootPath: normalizedFromPath, path: normalizedPath, allowRoot: false })) {
    return null
  }

  return join(resolve(toPath), relative(normalizedFromPath, normalizedPath))
}

function createRenamedRecentEntry({
  entry,
  rootPath,
  updatedAt
}: {
  entry: PersistedRecentEntry
  rootPath: string
  updatedAt: number
}): PersistedRecentEntry {
  if (entry.kind === 'file') {
    return {
      ...entry,
      rootPath,
      mainFilePath: rootPath,
      label: basename(rootPath),
      updatedAt
    }
  }

  return {
    ...entry,
    rootPath,
    mainFilePath: entry.mainFilePath
      ? createMovedWorkspacePath({
          fromPath: entry.rootPath,
          toPath: rootPath,
          path: entry.mainFilePath
        })
      : null,
    ...createMovedDocumentFileNavigationPolicy({
      entry,
      rootPath
    }),
    label: basename(rootPath),
    updatedAt
  }
}

function createMovedDocumentFileNavigationPolicy({
  entry,
  rootPath
}: {
  entry: PersistedRecentEntry
  rootPath: string
}): Pick<PersistedRecentEntry, 'documentFileNavigationPolicy'> | object {
  const policy = entry.documentFileNavigationPolicy
  if (!policy) return {}
  const focusFilePath = policy.focusFilePath
    ? createMovedWorkspacePath({
        fromPath: entry.rootPath,
        toPath: rootPath,
        path: policy.focusFilePath
      })
    : null
  const visibilityOverrides = Object.fromEntries(
    Object.entries(policy.visibilityOverrides).flatMap(([path, visibility]) => {
      const movedPath = createMovedWorkspacePath({
        fromPath: entry.rootPath,
        toPath: rootPath,
        path
      })
      return movedPath ? [[movedPath, visibility]] : []
    })
  )
  return {
    documentFileNavigationPolicy: { focusFilePath, visibilityOverrides }
  }
}

function createRenamedTypstFileName(sourcePath: string, name: string): string | null {
  if (!isSafeWorkspaceEntryName(name)) {
    return null
  }

  const extension = extname(sourcePath)
  if (extension.toLowerCase() !== '.typ') {
    return null
  }

  const requestedExtension = extname(name)
  if (requestedExtension && requestedExtension.toLowerCase() !== extension.toLowerCase()) {
    return null
  }

  return requestedExtension ? name : `${name}${extension}`
}

function normalizeDraftLabel(name: string): string | null {
  const label = name.trim()
  return label.length > 0 && label.length <= 120 && !/[\r\n]/u.test(label) ? label : null
}
