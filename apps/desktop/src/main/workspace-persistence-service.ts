import type { IpcMain } from 'electron'
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'

import {
  WORKSPACE_PERSISTENCE_CHANNELS,
  type PersistedRecentEntry,
  type PersistedWorkspaceOpenResult,
  type PersistedWorkspaceRecord,
  type PersistedWorkspaceSession,
  type WorkspacePersistenceApi
} from '../shared/workspace-persistence'

export interface WorkspacePersistenceServiceOptions {
  sessionFilePath: string
  now?: () => number
  selectTypstFile?: () => Promise<string | null>
  selectWorkspaceFolder?: () => Promise<string | null>
}

export function createWorkspacePersistenceService({
  sessionFilePath,
  now = Date.now,
  selectTypstFile = async () => null,
  selectWorkspaceFolder = async () => null
}: WorkspacePersistenceServiceOptions): WorkspacePersistenceApi {
  return {
    async loadSession() {
      try {
        const text = await readFile(sessionFilePath, 'utf8')
        return parsePersistedWorkspaceSession(text)
      } catch (error) {
        if (isNodeErrorCode(error, 'ENOENT')) {
          return null
        }
        return null
      }
    },
    async saveSession(session) {
      const normalizedSession = normalizePersistedWorkspaceSession(session)
      await mkdir(dirname(sessionFilePath), { recursive: true })
      const temporaryPath = `${sessionFilePath}.tmp`
      await writeFile(temporaryPath, `${JSON.stringify(normalizedSession, null, 2)}\n`, 'utf8')
      await rename(temporaryPath, sessionFilePath)
    },
    async openTypstFile() {
      const filePath = await selectTypstFile()
      if (!filePath || !filePath.endsWith('.typ')) {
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
    },
    async openWorkspaceFolder() {
      const folderPath = await selectWorkspaceFolder()
      if (!folderPath) {
        return null
      }

      const workspace = await createWorkspaceRecordFromFolder(folderPath)
      if (!workspace) {
        return null
      }

      return {
        workspace,
        recentEntry: {
          kind: 'workspace',
          rootPath: folderPath,
          mainFilePath: workspace.mainFilePath,
          label: basename(folderPath),
          updatedAt: now()
        }
      }
    },
    async openRecentEntry(entry) {
      const normalizedEntry = normalizeRecentEntry(entry)
      if (!normalizedEntry) {
        return null
      }

      if (normalizedEntry.kind === 'file') {
        const workspace = await createWorkspaceRecordFromTypstFile(normalizedEntry.mainFilePath)
        return workspace ? createOpenResultFromRecentEntry(workspace, normalizedEntry, now()) : null
      }

      if (normalizedEntry.kind === 'workspace') {
        const workspace = await createWorkspaceRecordFromFolder(normalizedEntry.rootPath)
        if (!workspace) {
          return null
        }
        const mainFilePath = workspace.files[normalizedEntry.mainFilePath]
          ? normalizedEntry.mainFilePath
          : workspace.mainFilePath
        return createOpenResultFromRecentEntry(
          {
            ...workspace,
            mainFilePath,
            activeSourceFilePath: mainFilePath
          },
          normalizedEntry,
          now()
        )
      }

      return null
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
  ipcMain.handle(WORKSPACE_PERSISTENCE_CHANNELS.openTypstFile, () => service.openTypstFile())
  ipcMain.handle(WORKSPACE_PERSISTENCE_CHANNELS.openWorkspaceFolder, () =>
    service.openWorkspaceFolder()
  )
  ipcMain.handle(WORKSPACE_PERSISTENCE_CHANNELS.openRecentEntry, (_event, entry: unknown) =>
    service.openRecentEntry(entry as PersistedRecentEntry)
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
              workspace.files[workspace.mainFilePath]?.contents
            )
          }
        : {}),
      updatedAt
    }
  }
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
  rootPath: string
): Promise<PersistedWorkspaceRecord | null> {
  const entries = await scanWorkspaceFolder(rootPath)
  const typFiles = entries
    .filter((entry) => entry.kind === 'typ')
    .map((entry) => entry.path)
    .sort(comparePath)
  const mainFilePath =
    typFiles.find((path) => basename(path).toLowerCase() === 'main.typ') ?? typFiles[0]

  if (!mainFilePath) {
    return null
  }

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

function createWorkspaceResourceKind(
  path: string
): PersistedWorkspaceRecord['resources'][string]['kind'] | null {
  const extension = extname(path).toLowerCase()
  if (
    extension === '.svg' ||
    extension === '.png' ||
    extension === '.jpg' ||
    extension === '.jpeg' ||
    extension === '.gif' ||
    extension === '.webp'
  ) {
    return 'image'
  }
  if (extension === '.bib') {
    return 'bibliography'
  }
  if (
    extension === '.csv' ||
    extension === '.json' ||
    extension === '.toml' ||
    extension === '.yaml' ||
    extension === '.yml'
  ) {
    return 'data'
  }
  if (
    extension === '.ttf' ||
    extension === '.otf' ||
    extension === '.woff' ||
    extension === '.woff2'
  ) {
    return 'font'
  }
  return null
}

function comparePath(left: string, right: string): number {
  return left.localeCompare(right, 'en')
}

function parsePersistedWorkspaceSession(text: string): PersistedWorkspaceSession | null {
  try {
    return normalizePersistedWorkspaceSession(JSON.parse(text))
  } catch {
    return null
  }
}

function normalizePersistedWorkspaceSession(value: unknown): PersistedWorkspaceSession {
  if (!isRecord(value) || value.version !== 1) {
    throw new Error('Invalid Tylina workspace session version')
  }

  const workspaces = asArray(value.workspaces)
    .map(normalizeWorkspaceRecord)
    .filter((workspace): workspace is PersistedWorkspaceRecord => Boolean(workspace))
  if (workspaces.length === 0) {
    throw new Error('Invalid Tylina workspace session: missing workspaces')
  }

  const currentWorkspaceRootPath =
    asString(value.currentWorkspaceRootPath) ?? workspaces[0]?.rootPath
  const currentWorkspace =
    workspaces.find((workspace) => workspace.rootPath === currentWorkspaceRootPath) ??
    workspaces[0]
  const activeSourceFilePath =
    asString(value.activeSourceFilePath) ??
    currentWorkspace.activeSourceFilePath ??
    currentWorkspace.mainFilePath

  return {
    version: 1,
    updatedAt: asFiniteNumber(value.updatedAt) ?? Date.now(),
    sidebarCollapsed: typeof value.sidebarCollapsed === 'boolean' ? value.sidebarCollapsed : true,
    currentWorkspaceRootPath: currentWorkspace.rootPath,
    activeSourceFilePath,
    mode: value.mode === 'split' ? 'split' : 'document',
    workspaces,
    recentEntries: asArray(value.recentEntries)
      .map(normalizeRecentEntry)
      .filter((entry): entry is PersistedRecentEntry => Boolean(entry))
  }
}

function normalizeWorkspaceRecord(value: unknown): PersistedWorkspaceRecord | null {
  if (!isRecord(value)) {
    return null
  }

  const rootPath = asString(value.rootPath)
  const mainFilePath = asString(value.mainFilePath)
  if (!rootPath || !mainFilePath || !mainFilePath.endsWith('.typ')) {
    return null
  }

  const files = normalizeFiles(value.files)
  if (!files[mainFilePath]) {
    return null
  }

  return {
    rootPath,
    mainFilePath,
    activeSourceFilePath: asString(value.activeSourceFilePath) ?? mainFilePath,
    files,
    resources: normalizeResources(value.resources)
  }
}

function normalizeRecentEntry(value: unknown): PersistedRecentEntry | null {
  if (!isRecord(value)) {
    return null
  }

  const kind = value.kind
  const rootPath = asString(value.rootPath)
  const mainFilePath = asString(value.mainFilePath)
  const label = asString(value.label)
  if (
    (kind !== 'untitled' && kind !== 'workspace' && kind !== 'file') ||
    !rootPath ||
    !mainFilePath ||
    !label
  ) {
    return null
  }

  return {
    kind,
    rootPath,
    mainFilePath,
    label,
    ...(typeof value.contentSummary === 'string'
      ? { contentSummary: value.contentSummary }
      : {}),
    updatedAt: asFiniteNumber(value.updatedAt) ?? Date.now()
  }
}

function createTypstSourceSummary(source: string | undefined): string | null {
  if (!source) {
    return null
  }

  const firstContentLine = source
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .find((line) => line.length > 0 && !line.startsWith('//'))
  if (!firstContentLine) {
    return null
  }

  return stripTypstPreviewMarker(firstContentLine).slice(0, 80)
}

function stripTypstPreviewMarker(line: string): string {
  const heading = line.match(/^=+\s+(.+)$/u)
  if (heading) {
    return heading[1].trim()
  }

  const listItem = line.match(/^[-+]\s+(.+)$/u)
  if (listItem) {
    return listItem[1].trim()
  }

  const termItem = line.match(/^\/\s*([^:]+):\s*(.*)$/u)
  if (termItem) {
    const term = termItem[1].trim()
    const description = termItem[2].trim()
    return description ? `${term}: ${description}` : term
  }

  return line
}

function normalizeFiles(value: unknown): PersistedWorkspaceRecord['files'] {
  if (!isRecord(value)) {
    return {}
  }

  const files: PersistedWorkspaceRecord['files'] = {}
  for (const [path, file] of Object.entries(value)) {
    if (!isRecord(file) || file.path !== path || typeof file.contents !== 'string') {
      continue
    }
    files[path] = { path, contents: file.contents }
  }
  return files
}

function normalizeResources(value: unknown): PersistedWorkspaceRecord['resources'] {
  if (!isRecord(value)) {
    return {}
  }

  const resources: PersistedWorkspaceRecord['resources'] = {}
  for (const [path, resource] of Object.entries(value)) {
    if (!isRecord(resource) || resource.path !== path || typeof resource.kind !== 'string') {
      continue
    }
    if (!isWorkspaceResourceKind(resource.kind)) {
      continue
    }
    resources[path] = {
      path,
      kind: resource.kind,
      ...(typeof resource.contentsBase64 === 'string'
        ? { contentsBase64: resource.contentsBase64 }
        : {})
    }
  }
  return resources
}

function isWorkspaceResourceKind(
  kind: string
): kind is PersistedWorkspaceRecord['resources'][string]['kind'] {
  return (
    kind === 'image' ||
    kind === 'data' ||
    kind === 'bibliography' ||
    kind === 'font' ||
    kind === 'other'
  )
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function asFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNodeErrorCode(error: unknown, code: string): boolean {
  return isRecord(error) && error.code === code
}
