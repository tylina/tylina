import type { IpcMain } from 'electron'
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'

import {
  WORKSPACE_PERSISTENCE_CHANNELS,
  type PersistedRecentEntry,
  type PersistedWorkspaceOpenResult,
  type PersistedWorkspaceRecord,
  type PersistedWorkspaceSession,
  type WorkspaceItemSelection,
  type WorkspacePersistenceApi
} from '../shared/workspace-persistence'
import {
  createTypstSourceSummary,
  createWorkspaceResourceKind,
  isNodeErrorCode,
  normalizePersistedWorkspaceSession,
  normalizeRecentEntry,
  parsePersistedDraftMetadata,
  parsePersistedWorkspaceRecent,
  parsePersistedWorkspaceSettings,
  type PersistedDraftMetadata,
  type PersistedWorkspaceRecentFile,
  type PersistedWorkspaceSettingsFile
} from './workspace-persistence-normalization'

export interface WorkspacePersistenceServiceOptions {
  settingsFilePath: string
  recentFilePath: string
  draftsDirPath: string
  now?: () => number
  selectWorkspaceItem?: () => Promise<WorkspaceItemSelection | null>
  selectTypstFile?: () => Promise<string | null>
  selectWorkspaceFolder?: () => Promise<string | null>
}

export function createWorkspacePersistenceService({
  settingsFilePath,
  recentFilePath,
  draftsDirPath,
  now = Date.now,
  selectWorkspaceItem = async () => null,
  selectTypstFile = async () => null,
  selectWorkspaceFolder = async () => null
}: WorkspacePersistenceServiceOptions): WorkspacePersistenceApi {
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
      const selection = await selectWorkspaceItem()
      if (!selection) {
        return null
      }

      return selection.kind === 'workspace'
        ? openWorkspaceFolderPath(selection.path, now)
        : openTypstFilePath(selection.path, now)
    },
    async openTypstFile() {
      const filePath = await selectTypstFile()
      return filePath ? openTypstFilePath(filePath, now) : null
    },
    async openWorkspaceFolder() {
      const folderPath = await selectWorkspaceFolder()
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
        return workspace ? createOpenResultFromRecentEntry(workspace, normalizedEntry, now()) : null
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
    }
  }
}

export function registerWorkspacePersistenceIpc(
  ipcMain: Pick<IpcMain, 'handle'>,
  service: WorkspacePersistenceApi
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
      ...(entry.kind === 'file' || entry.kind === 'untitled'
        ? {
            contentSummary: createTypstSourceSummary(
              workspace.mainFilePath ? workspace.files[workspace.mainFilePath]?.contents : undefined
            )
          }
        : {}),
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
      updatedAt: now()
    }
  }
}

interface PersistedDraftFile {
  dirPath: string
  metadataPath: string
  files: Array<{
    storagePath: string
    contents: string
  }>
  resources: Array<{
    storagePath: string
    contentsBase64: string
  }>
  metadata: PersistedDraftMetadata
}

function createSplitWorkspacePersistenceState({
  session,
  draftsDirPath
}: {
  session: PersistedWorkspaceSession
  draftsDirPath: string
}): {
  settings: PersistedWorkspaceSettingsFile
  recent: PersistedWorkspaceRecentFile
  drafts: PersistedDraftFile[]
} {
  const drafts = session.workspaces
    .filter(isPersistableDraftWorkspaceRecord)
    .map((workspace) => createPersistedDraftFile({ workspace, session, draftsDirPath }))

  return {
    settings: {
      version: 1,
      updatedAt: session.updatedAt,
      sidebarCollapsed: session.sidebarCollapsed,
      currentWorkspaceRootPath: session.currentWorkspaceRootPath,
      activeSourceFilePath: session.activeSourceFilePath,
      mode: session.mode
    },
    recent: {
      version: 1,
      updatedAt: session.updatedAt,
      recentEntries: session.recentEntries,
      workspaces: session.workspaces.filter(
        (workspace) => !isUntitledDraftRootPath(workspace.rootPath)
      )
    },
    drafts
  }
}

function createPersistedDraftFile({
  workspace,
  session,
  draftsDirPath
}: {
  workspace: PersistableDraftWorkspaceRecord
  session: PersistedWorkspaceSession
  draftsDirPath: string
}): PersistedDraftFile {
  const draftId = createDraftIdFromRootPath(workspace.rootPath)
  const dirPath = createDraftDirectoryPath(draftsDirPath, draftId)
  const files = Object.values(workspace.files).flatMap((file) => {
    const storagePath = createDraftStoragePath({
      dirPath,
      rootPath: workspace.rootPath,
      virtualPath: file.path
    })
    return storagePath ? [{ storagePath, contents: file.contents }] : []
  })
  const resources = Object.values(workspace.resources).flatMap((resource) => {
    const storagePath = createDraftStoragePath({
      dirPath,
      rootPath: workspace.rootPath,
      virtualPath: resource.path
    })
    return storagePath && resource.contentsBase64
      ? [{ storagePath, contentsBase64: resource.contentsBase64 }]
      : []
  })

  return {
    dirPath,
    metadataPath: join(dirPath, 'metadata.json'),
    files,
    resources,
    metadata: {
      version: 1,
      kind: 'untitled',
      rootPath: workspace.rootPath,
      mainFilePath: workspace.mainFilePath,
      activeSourceFilePath: workspace.activeSourceFilePath,
      label: createDraftDisplayTitle({ workspace, session }),
      title: createDraftTitle({ workspace, session }),
      updatedAt: session.updatedAt
    }
  }
}

type PersistableDraftWorkspaceRecord = PersistedWorkspaceRecord & {
  mainFilePath: string
  activeSourceFilePath: string
}

function isPersistableDraftWorkspaceRecord(
  workspace: PersistedWorkspaceRecord
): workspace is PersistableDraftWorkspaceRecord {
  return (
    isUntitledDraftRootPath(workspace.rootPath) &&
    Boolean(workspace.mainFilePath) &&
    Boolean(workspace.activeSourceFilePath)
  )
}

async function createPersistedWorkspaceSessionFromSplitFiles({
  settings,
  recent,
  draftsDirPath
}: {
  settings: PersistedWorkspaceSettingsFile
  recent: PersistedWorkspaceRecentFile
  draftsDirPath: string
}): Promise<PersistedWorkspaceSession | null> {
  const draftWorkspace = await readPersistedUntitledDraftWorkspace(draftsDirPath)
  const workspaces = [...recent.workspaces, ...draftWorkspace]
  if (workspaces.length === 0) {
    return null
  }

  return normalizePersistedWorkspaceSession({
    version: 1,
    updatedAt: Math.max(settings.updatedAt, recent.updatedAt),
    sidebarCollapsed: settings.sidebarCollapsed,
    currentWorkspaceRootPath: settings.currentWorkspaceRootPath,
    activeSourceFilePath: settings.activeSourceFilePath,
    mode: settings.mode,
    workspaces,
    recentEntries: recent.recentEntries
  })
}

async function readPersistedUntitledDraftWorkspace(
  draftsDirPath: string
): Promise<PersistedWorkspaceRecord[]> {
  try {
    const entries = await readdir(draftsDirPath, { withFileTypes: true })
    const draftWorkspaces: PersistedWorkspaceRecord[] = []
    for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name, 'en'))) {
      if (!entry.isDirectory()) {
        continue
      }
      const dirPath = join(draftsDirPath, entry.name)
      const workspace = await readPersistedDraftWorkspace(dirPath)
      if (workspace) {
        draftWorkspaces.push(workspace)
      }
    }
    return draftWorkspaces
  } catch {
    return []
  }
}

async function readPersistedDraftWorkspace(
  dirPath: string
): Promise<PersistedWorkspaceRecord | null> {
  try {
    const metadata = parsePersistedDraftMetadata(
      await readFile(join(dirPath, 'metadata.json'), 'utf8')
    )
    const entries = await scanPersistedDraftFolder({
      dirPath,
      rootPath: metadata.rootPath
    })
    const files: PersistedWorkspaceRecord['files'] = {}
    const resources: PersistedWorkspaceRecord['resources'] = {}
    for (const entry of entries) {
      if (entry.virtualPath.endsWith('.typ')) {
        files[entry.virtualPath] = {
          path: entry.virtualPath,
          contents: await readFile(entry.storagePath, 'utf8')
        }
        continue
      }

      const resourceKind = createWorkspaceResourceKind(entry.virtualPath)
      if (!resourceKind) {
        continue
      }
      resources[entry.virtualPath] = {
        path: entry.virtualPath,
        kind: resourceKind,
        contentsBase64: (await readFile(entry.storagePath)).toString('base64')
      }
    }

    if (!files[metadata.mainFilePath]) {
      return null
    }

    return {
      rootPath: metadata.rootPath,
      mainFilePath: metadata.mainFilePath,
      activeSourceFilePath: files[metadata.activeSourceFilePath]
        ? metadata.activeSourceFilePath
        : metadata.mainFilePath,
      files,
      resources
    }
  } catch {
    return null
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
    .filter((entry) => entry.kind === 'typ')
    .map((entry) => entry.path)
    .sort(comparePath)
  const mainFilePath =
    preferredMainFilePath && typFiles.includes(preferredMainFilePath)
      ? preferredMainFilePath
      : null

  const files: PersistedWorkspaceRecord['files'] = {}
  for (const path of typFiles) {
    files[path] = { path, contents: await readFile(path, 'utf8') }
  }

  const resources: PersistedWorkspaceRecord['resources'] = {}
  for (const entry of entries) {
    if (entry.kind === 'typ') {
      continue
    }
    const resourceKind = createWorkspaceResourceKind(entry.path)
    if (!resourceKind) {
      continue
    }
    resources[entry.path] = {
      path: entry.path,
      kind: resourceKind,
      contentsBase64: (await readFile(entry.path)).toString('base64')
    }
  }

  return {
    rootPath,
    mainFilePath,
    activeSourceFilePath: mainFilePath,
    files,
    resources
  }
}

interface ScannedWorkspaceEntry {
  path: string
  kind: 'typ' | 'resource'
}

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
    if (entry.name.startsWith('.') || shouldSkipWorkspaceDirectory(entry.name)) {
      continue
    }

    const path = join(currentPath, entry.name)
    if (entry.isDirectory()) {
      await scanWorkspaceFolderInto(path, scannedEntries)
      continue
    }

    if (!entry.isFile()) {
      continue
    }

    if (path.endsWith('.typ')) {
      scannedEntries.push({ path, kind: 'typ' })
      continue
    }

    if (createWorkspaceResourceKind(path)) {
      scannedEntries.push({ path, kind: 'resource' })
    }
  }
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

function normalizePath(path: string): string {
  return path.replace(/\\/gu, '/').replace(/\/+$/u, '') || '/'
}

function isUntitledDraftRootPath(rootPath: string): boolean {
  const normalizedRootPath = normalizePath(rootPath)
  return normalizedRootPath.startsWith('/drafts/')
}

function createDraftIdFromRootPath(rootPath: string): string {
  const normalizedRootPath = normalizePath(rootPath)
  const draftId = normalizedRootPath.slice('/drafts/'.length).split('/').filter(Boolean)[0]

  return sanitizeDraftId(draftId ?? 'draft')
}

function createDraftDirectoryPath(draftsDirPath: string, draftId: string): string {
  return join(draftsDirPath, sanitizeDraftId(draftId))
}

function createDraftStoragePath({
  dirPath,
  rootPath,
  virtualPath
}: {
  dirPath: string
  rootPath: string
  virtualPath: string
}): string | null {
  const normalizedRootPath = normalizePath(rootPath)
  const normalizedVirtualPath = normalizePath(virtualPath)
  if (
    normalizedVirtualPath !== normalizedRootPath &&
    !normalizedVirtualPath.startsWith(`${normalizedRootPath}/`)
  ) {
    return null
  }

  const relativePath = normalizedVirtualPath
    .slice(normalizedRootPath.length)
    .replace(/^\/+/u, '')
  if (!relativePath || relativePath.split('/').some((part) => part === '..')) {
    return null
  }

  return join(dirPath, ...relativePath.split('/'))
}

interface PersistedDraftFolderEntry {
  storagePath: string
  virtualPath: string
}

async function scanPersistedDraftFolder({
  dirPath,
  rootPath
}: {
  dirPath: string
  rootPath: string
}): Promise<PersistedDraftFolderEntry[]> {
  const entries: PersistedDraftFolderEntry[] = []
  await scanPersistedDraftFolderInto({
    dirPath,
    rootPath: normalizePath(rootPath),
    relativeParts: [],
    entries
  })
  return entries.sort((left, right) => comparePath(left.virtualPath, right.virtualPath))
}

async function scanPersistedDraftFolderInto({
  dirPath,
  rootPath,
  relativeParts,
  entries
}: {
  dirPath: string
  rootPath: string
  relativeParts: string[]
  entries: PersistedDraftFolderEntry[]
}): Promise<void> {
  const currentPath = join(dirPath, ...relativeParts)
  const directoryEntries = await readdir(currentPath, { withFileTypes: true })
  for (const entry of directoryEntries.sort((left, right) =>
    left.name.localeCompare(right.name, 'en')
  )) {
    if (relativeParts.length === 0 && entry.name === 'metadata.json') {
      continue
    }
    if (entry.name.endsWith('.tmp')) {
      continue
    }

    const nextRelativeParts = [...relativeParts, entry.name]
    if (entry.isDirectory()) {
      await scanPersistedDraftFolderInto({
        dirPath,
        rootPath,
        relativeParts: nextRelativeParts,
        entries
      })
      continue
    }

    if (!entry.isFile()) {
      continue
    }

    entries.push({
      storagePath: join(dirPath, ...nextRelativeParts),
      virtualPath: `${rootPath}/${nextRelativeParts.join('/')}`
    })
  }
}

function createDraftDisplayTitle({
  workspace,
  session
}: {
  workspace: PersistedWorkspaceRecord
  session: PersistedWorkspaceSession
}): string {
  return createDraftTitle({ workspace, session }) ?? 'Untitled'
}

function createDraftTitle({
  workspace,
  session
}: {
  workspace: PersistedWorkspaceRecord
  session: PersistedWorkspaceSession
}): string | null {
  const existingEntry = session.recentEntries.find(
    (entry) =>
      entry.kind === 'untitled' &&
      entry.rootPath === workspace.rootPath &&
      entry.mainFilePath === workspace.mainFilePath
  )

  if (!existingEntry || existingEntry.label === 'Untitled') {
    return null
  }

  return existingEntry.label
}

function sanitizeDraftId(draftId: string): string {
  return draftId.replace(/[^0-9A-Za-z_-]/gu, '-').replace(/-+/gu, '-') || 'draft'
}
