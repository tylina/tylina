import type { IpcMain } from 'electron'
import { lstat, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join, relative, resolve } from 'node:path'

import {
  WORKSPACE_PERSISTENCE_CHANNELS,
  type PersistedRecentEntry,
  type PersistedWorkspaceOpenResult,
  type PersistedWorkspaceRecord,
  type PersistedWorkspaceSession,
  type WorkspaceFolderChangedEvent,
  type WorkspaceFolderRefreshRequest,
  type WorkspaceImportEntriesRequest,
  type WorkspaceMoveEntryRequest,
  type WorkspacePastedImageDiscardRequest,
  type WorkspacePastedImageWriteRequest,
  type WorkspacePathMove,
  type WorkspaceRecentEntryRenameRequest,
  type WorkspaceRecentEntryRenameResult,
  type WorkspaceRenameEntryResult,
  type WorkspaceCreateEntryRequest,
  type WorkspaceDeleteEntryRequest,
  type WorkspaceItemSelection,
  type WorkspacePersistenceApi,
  type WorkspaceRenameEntryRequest
} from '../../shared/workspace-persistence'
import {
  createTypstSourceSummary,
  createWorkspaceResourceKind,
  isNodeErrorCode,
  normalizePersistedWorkspaceSession,
  normalizeRecentEntry,
  parsePersistedWorkspaceRecent,
  parsePersistedWorkspaceSettings
} from './normalization'
import {
  createDraftDirectoryPath,
  createDraftIdFromRootPath,
  createPersistedWorkspaceSessionFromSplitFiles,
  createSplitWorkspacePersistenceState,
  readPersistedDraftWorkspace
} from './drafts'
import {
  createWorkspaceFolderWatcher,
  type WorkspaceFolderWatcher
} from './watcher'
import { decodeEditableUtf8Text } from './text-content'
import {
  importWorkspaceEntriesOnDisk,
  moveWorkspaceEntryOnDisk
} from './entry-transfers'
import { isPathInsideWorkspace, isSafeWorkspaceEntryName } from './path-boundary'
import { discardPastedWorkspaceImage, writePastedWorkspaceImage } from './pasted-image'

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
  revealPathInFinder?: (path: string) => Promise<void> | void
  showPathInfo?: (path: string) => Promise<void> | void
  openPath?: (path: string) => Promise<void> | void
  copyText?: (text: string) => Promise<void> | void
  deleteAppWorkspaceData?: (rootPath: string) => Promise<void>
  moveAppWorkspaceData?: (fromRootPath: string, toRootPath: string) => Promise<void>
  createWorkspaceFolderWatcher?: (options: {
    rootPath: string
    onInvalidate: () => void
  }) => WorkspaceFolderWatcher
}

export interface WorkspacePickerOptions {
  defaultPath?: string
}

export interface WorkspacePersistenceService
  extends Omit<
    WorkspacePersistenceApi,
    'setWorkspaceFolderWatch' | 'onWorkspaceFolderChanged' | 'resolveDroppedFilePath'
  > {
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
  revealPathInFinder = async () => undefined,
  showPathInfo = revealPathInFinder,
  openPath = revealPathInFinder,
  copyText = async () => undefined,
  deleteAppWorkspaceData = async () => undefined,
  moveAppWorkspaceData = async () => undefined,
  createWorkspaceFolderWatcher: createFolderWatcher = createWorkspaceFolderWatcher
}: WorkspacePersistenceServiceOptions): WorkspacePersistenceService {
  let lastExternalWorkspacePickerDirectoryPath: string | null = null
  let workspaceFolderWatcher: WorkspaceFolderWatcher | null = null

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
          await readFile(settingsFilePath, 'utf8')
        )
        const recent = parsePersistedWorkspaceRecent(await readFile(recentFilePath, 'utf8'))
        return await createPersistedWorkspaceSessionFromSplitFiles({
          settings,
          recent,
          draftsDirPath
        })
      } catch (error) {
        if (isNodeErrorCode(error, 'ENOENT')) {
          return null
        }
        return null
      }
    },
    async saveSession(session) {
      const normalizedSession = normalizePersistedWorkspaceSession(session)
      lastExternalWorkspacePickerDirectoryPath =
        createRecentWorkspacePickerDefaultPath(normalizedSession.recentEntries) ??
        lastExternalWorkspacePickerDirectoryPath
      const splitState = createSplitWorkspacePersistenceState({
        session: normalizedSession,
        draftsDirPath
      })
      await writeJsonFile(settingsFilePath, splitState.settings)
      await writeJsonFile(recentFilePath, splitState.recent)
      for (const draft of splitState.drafts) {
        await rm(draft.dirPath, { recursive: true, force: true })
        await mkdir(draft.dirPath, { recursive: true })
        await writeJsonFile(draft.metadataPath, draft.metadata)
        for (const file of draft.files) {
          await writeAtomicFile(file.storagePath, file.contents)
        }
        for (const resource of draft.resources) {
          await writeAtomicBufferFile(
            resource.storagePath,
            Buffer.from(resource.contentsBase64, 'base64')
          )
        }
      }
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
    async openWorkspaceFolder() {
      const folderPath = await selectWorkspaceFolder(await createWorkspacePickerOptions())
      if (folderPath) {
        rememberExternalWorkspacePickerDirectoryPath(folderPath)
      }
      return folderPath ? openWorkspaceFolderPath(folderPath, now) : null
    },
    async openRecentEntry(entry) {
      const normalizedEntry = normalizeRecentEntry(entry)
      if (!normalizedEntry) {
        return null
      }

      if (normalizedEntry.kind === 'file') {
        if (!normalizedEntry.mainFilePath) {
          return null
        }
        const workspace = await createWorkspaceRecordFromTypstFile(normalizedEntry.mainFilePath)
        if (!workspace) {
          return null
        }
        rememberExternalWorkspacePickerDirectoryPath(normalizedEntry.rootPath)
        return createOpenResultFromRecentEntry(workspace, normalizedEntry, now())
      }

      if (normalizedEntry.kind === 'untitled') {
        const workspace = await readPersistedDraftWorkspace(
          createDraftDirectoryPath(
            draftsDirPath,
            createDraftIdFromRootPath(normalizedEntry.rootPath)
          )
        )
        return workspace ? createOpenResultFromRecentEntry(workspace, normalizedEntry, now()) : null
      }

      if (normalizedEntry.kind === 'workspace') {
        const workspace = await createWorkspaceRecordFromFolder(
          normalizedEntry.rootPath,
          normalizedEntry.mainFilePath
        )
        if (!workspace) {
          return null
        }
        rememberExternalWorkspacePickerDirectoryPath(normalizedEntry.rootPath)
        return createOpenResultFromRecentEntry(workspace, normalizedEntry, now())
      }

      return null
    },
    async deleteRecentEntry(entry) {
      const normalizedEntry = normalizeRecentEntry(entry)
      if (!normalizedEntry || normalizedEntry.kind !== 'untitled') {
        return
      }

      await rm(
        createDraftDirectoryPath(
          draftsDirPath,
          createDraftIdFromRootPath(normalizedEntry.rootPath)
        ),
        {
          recursive: true,
          force: true
        }
      )
      await deleteAppWorkspaceData(normalizedEntry.rootPath).catch((error) => {
        console.error('Delete workspace app data failed', error)
      })
    },
    async renameRecentEntry(request) {
      return renameRecentEntry(request)
    },
    async createWorkspaceEntry(request) {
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
    async discardPastedWorkspaceImage(request) {
      await discardPastedWorkspaceImage({ request, draftsDirPath })
    },
    async deleteWorkspaceEntry(request) {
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
    async revealWorkspacePath(path) {
      await revealPathInFinder(path)
    },
    async showWorkspacePathInfo(path) {
      await showPathInfo(path)
    },
    async openWorkspacePath(path) {
      await openPath(path)
    },
    async copyWorkspaceText(text) {
      await copyText(text)
    },
    async refreshWorkspaceFolder(request) {
      return refreshWorkspaceFolder(request)
    },
    async watchWorkspaceFolder(rootPath, onChanged) {
      workspaceFolderWatcher?.close()
      workspaceFolderWatcher = null
      if (!rootPath) {
        return
      }

      const normalizedRootPath = resolve(rootPath)
      workspaceFolderWatcher = createFolderWatcher({
        rootPath: normalizedRootPath,
        onInvalidate: () => onChanged({ rootPath: normalizedRootPath })
      })
    },
    dispose() {
      workspaceFolderWatcher?.close()
      workspaceFolderWatcher = null
    }
  }

  function rememberExternalWorkspacePickerDirectoryPath(path: string): void {
    lastExternalWorkspacePickerDirectoryPath = dirname(path)
  }
}

async function refreshWorkspaceFolder(
  request: WorkspaceFolderRefreshRequest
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
    return await createWorkspaceRecordFromFolder(rootPath, request.currentMainFilePath)
  } catch {
    return null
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
    const recent = parsePersistedWorkspaceRecent(await readFile(recentFilePath, 'utf8'))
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
    service.saveSession(normalizePersistedWorkspaceSession(session))
  )
  ipcMain.handle(WORKSPACE_PERSISTENCE_CHANNELS.openWorkspaceItem, () =>
    service.openWorkspaceItem()
  )
  ipcMain.handle(WORKSPACE_PERSISTENCE_CHANNELS.openTypstFile, () => service.openTypstFile())
  ipcMain.handle(WORKSPACE_PERSISTENCE_CHANNELS.openWorkspaceFolder, () =>
    service.openWorkspaceFolder()
  )
  ipcMain.handle(WORKSPACE_PERSISTENCE_CHANNELS.openRecentEntry, (_event, entry: unknown) =>
    service.openRecentEntry(entry as PersistedRecentEntry)
  )
  ipcMain.handle(WORKSPACE_PERSISTENCE_CHANNELS.deleteRecentEntry, (_event, entry: unknown) =>
    service.deleteRecentEntry(entry as PersistedRecentEntry)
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
    WORKSPACE_PERSISTENCE_CHANNELS.discardPastedWorkspaceImage,
    (_event, request: unknown) =>
      service.discardPastedWorkspaceImage(request as WorkspacePastedImageDiscardRequest)
  )
  ipcMain.handle(WORKSPACE_PERSISTENCE_CHANNELS.deleteWorkspaceEntry, (_event, request: unknown) =>
    service.deleteWorkspaceEntry(request as WorkspaceDeleteEntryRequest)
  )
  ipcMain.handle(WORKSPACE_PERSISTENCE_CHANNELS.revealWorkspacePath, (_event, path: unknown) =>
    service.revealWorkspacePath(typeof path === 'string' ? path : '')
  )
  ipcMain.handle(WORKSPACE_PERSISTENCE_CHANNELS.showWorkspacePathInfo, (_event, path: unknown) =>
    service.showWorkspacePathInfo(typeof path === 'string' ? path : '')
  )
  ipcMain.handle(WORKSPACE_PERSISTENCE_CHANNELS.openWorkspacePath, (_event, path: unknown) =>
    service.openWorkspacePath(typeof path === 'string' ? path : '')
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
    WORKSPACE_PERSISTENCE_CHANNELS.setWorkspaceFolderWatch,
    (event, rootPath: unknown) =>
      service.watchWorkspaceFolder(typeof rootPath === 'string' ? rootPath : null, (change) => {
        if (!event.sender.isDestroyed()) {
          event.sender.send(WORKSPACE_PERSISTENCE_CHANNELS.workspaceFolderChanged, change)
        }
      })
  )
}

function normalizeWorkspaceFolderRefreshRequest(value: unknown): WorkspaceFolderRefreshRequest {
  const request = value as Partial<WorkspaceFolderRefreshRequest>
  return {
    rootPath: typeof request?.rootPath === 'string' ? request.rootPath : '',
    currentMainFilePath:
      typeof request?.currentMainFilePath === 'string' ? request.currentMainFilePath : null
  }
}

function createOpenResultFromRecentEntry(
  workspace: PersistedWorkspaceRecord,
  entry: PersistedRecentEntry,
  updatedAt: number
): PersistedWorkspaceOpenResult {
  return {
    workspace,
    recentEntry: {
      ...entry,
      contentSummary: createTypstSourceSummary(
        workspace.mainFilePath ? workspace.files[workspace.mainFilePath]?.contents : undefined
      ),
      updatedAt
    }
  }
}

async function openTypstFilePath(
  filePath: string,
  now: () => number
): Promise<PersistedWorkspaceOpenResult | null> {
  if (!filePath.endsWith('.typ')) {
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
  await writeAtomicFile(path, `${JSON.stringify(value, null, 2)}\n`)
}

async function writeAtomicFile(path: string, contents: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const temporaryPath = `${path}.tmp`
  await writeFile(temporaryPath, contents, 'utf8')
  await rename(temporaryPath, path)
}

async function writeAtomicBufferFile(path: string, contents: Uint8Array): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const temporaryPath = `${path}.tmp`
  await writeFile(temporaryPath, contents)
  await rename(temporaryPath, path)
}

async function createWorkspaceRecordFromTypstFile(
  mainFilePath: string
): Promise<PersistedWorkspaceRecord | null> {
  try {
    const contents = await readFile(mainFilePath, 'utf8')
    return {
      rootPath: dirname(mainFilePath),
      mainFilePath,
      activeSourceFilePath: mainFilePath,
      files: {
        [mainFilePath]: { path: mainFilePath, contents }
      },
      resources: {}
    }
  } catch {
    return null
  }
}

async function createWorkspaceRecordFromFolder(
  rootPath: string,
  preferredMainFilePath: string | null
): Promise<PersistedWorkspaceRecord | null> {
  const entries = await scanWorkspaceFolder(rootPath)
  const typFiles = entries
    .filter((entry) => entry.kind === 'text' && entry.path.endsWith('.typ'))
    .map((entry) => entry.path)
    .sort(comparePath)
  const mainFilePath =
    preferredMainFilePath && typFiles.includes(preferredMainFilePath)
      ? preferredMainFilePath
      : null

  const files: PersistedWorkspaceRecord['files'] = {}
  for (const entry of entries) {
    if (entry.kind !== 'text') continue
    files[entry.path] = { path: entry.path, contents: entry.contents }
  }

  const resources: PersistedWorkspaceRecord['resources'] = {}
  for (const entry of entries) {
    if (entry.kind !== 'resource') {
      continue
    }
    resources[entry.path] = {
      path: entry.path,
      kind: createWorkspaceResourceKind(entry.path) ?? 'other',
      contentsBase64: entry.contentsBase64
    }
  }
  const folders = entries
    .filter((entry) => entry.kind === 'folder')
    .map((entry) => entry.path)

  return {
    rootPath,
    mainFilePath,
    activeSourceFilePath: mainFilePath,
    ...(folders.length > 0 ? { folders } : {}),
    files,
    resources
  }
}

type ScannedWorkspaceEntry =
  | { path: string; kind: 'folder' }
  | { path: string; kind: 'text'; contents: string }
  | { path: string; kind: 'resource'; contentsBase64: string }

async function scanWorkspaceFolder(rootPath: string): Promise<ScannedWorkspaceEntry[]> {
  const scannedEntries: ScannedWorkspaceEntry[] = []
  await scanWorkspaceFolderInto(rootPath, scannedEntries)
  return scannedEntries.sort((left, right) => comparePath(left.path, right.path))
}

async function scanWorkspaceFolderInto(
  currentPath: string,
  scannedEntries: ScannedWorkspaceEntry[]
): Promise<void> {
  const directoryEntries = await readdir(currentPath, { withFileTypes: true })
  for (const entry of directoryEntries.sort((left, right) =>
    left.name.localeCompare(right.name, 'en')
  )) {
    if (entry.name === '.git' || shouldSkipWorkspaceDirectory(entry.name)) {
      continue
    }

    const path = join(currentPath, entry.name)
    if (entry.isDirectory()) {
      scannedEntries.push({ path, kind: 'folder' })
      await scanWorkspaceFolderInto(path, scannedEntries)
      continue
    }

    if (!entry.isFile()) {
      continue
    }

    const bytes = await readFile(path)
    const text = decodeEditableUtf8Text(bytes, path)
    scannedEntries.push(
      text === null
        ? { path, kind: 'resource', contentsBase64: bytes.toString('base64') }
        : { path, kind: 'text', contents: text }
    )
  }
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
    label: basename(rootPath),
    updatedAt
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

function shouldSkipWorkspaceDirectory(name: string): boolean {
  return (
    name === 'node_modules' ||
    name === 'target' ||
    name === 'dist' ||
    name === 'build' ||
    name === 'out'
  )
}

function comparePath(left: string, right: string): number {
  return left.localeCompare(right, 'en')
}
