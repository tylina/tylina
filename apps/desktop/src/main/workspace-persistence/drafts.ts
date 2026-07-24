import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'

import type {
  PersistedRecentEntry,
  PersistedWorkspaceRecord,
  PersistedWorkspaceSession,
  PersistedWorkspaceSessionReference,
  WorkspaceSessionSaveRequest
} from '../../shared/workspace-persistence'
import {
  createWorkspaceResourceKind,
  normalizePersistedWorkspaceSession,
  parsePersistedDraftMetadata,
  type PersistedDraftMetadata,
  type PersistedWorkspaceRecentFile,
  type PersistedWorkspaceSettingsFile
} from './normalization'
import { decodeEditableUtf8Text } from './text-content'
import {
  createWorkspaceRecordFromFolder,
  createWorkspaceRecordFromTypstFile
} from './workspace-record'

export interface PersistedDraftFile {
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

export function createSplitWorkspacePersistenceState({
  request,
  draftsDirPath
}: {
  request: WorkspaceSessionSaveRequest
  draftsDirPath: string
}): {
  settings: PersistedWorkspaceSettingsFile
  recent: PersistedWorkspaceRecentFile
  drafts: PersistedDraftFile[]
} {
  const drafts = request.draftWorkspace && isPersistableDraftWorkspaceRecord(request.draftWorkspace)
    ? [createPersistedDraftFile({ workspace: request.draftWorkspace, session: request, draftsDirPath })]
    : []

  return {
    settings: {
      version: 2,
      updatedAt: request.updatedAt,
      sidebarCollapsed: request.sidebarCollapsed,
      currentWorkspaceRootPath: request.currentWorkspace.workspaceRootPath,
      activeSourceFilePath: request.currentWorkspace.activeSourceFilePath,
      mode: request.mode,
      currentWorkspace: request.currentWorkspace
    },
    recent: {
      version: 2,
      updatedAt: request.updatedAt,
      recentEntries: request.recentEntries,
      workspaces: []
    },
    drafts
  }
}

export async function createPersistedWorkspaceSessionFromSplitFiles({
  settings,
  recent,
  draftsDirPath
}: {
  settings: PersistedWorkspaceSettingsFile
  recent: PersistedWorkspaceRecentFile
  draftsDirPath: string
}): Promise<PersistedWorkspaceSession | null> {
  const draftWorkspaces = await readPersistedUntitledDraftWorkspace(draftsDirPath)
  if (settings.version === 2 && settings.currentWorkspace) {
    const requestedWorkspace = await restoreWorkspaceFromReference({
      reference: settings.currentWorkspace,
      draftWorkspaces
    })
    const currentWorkspace = requestedWorkspace ??
      await restoreFirstAvailableRecentWorkspace({
        recentEntries: recent.recentEntries,
        draftWorkspaces
      })
    if (!currentWorkspace) {
      return null
    }
    const workspaces = [
      currentWorkspace,
      ...draftWorkspaces.filter((workspace) => workspace.rootPath !== currentWorkspace.rootPath)
    ]
    return normalizePersistedWorkspaceSession({
      version: 1,
      updatedAt: Math.max(settings.updatedAt, recent.updatedAt),
      sidebarCollapsed: settings.sidebarCollapsed,
      currentWorkspaceRootPath: currentWorkspace.rootPath,
      activeSourceFilePath: currentWorkspace.activeSourceFilePath,
      mode: settings.mode,
      workspaces,
      recentEntries: recent.recentEntries
    })
  }

  const workspaces = [...recent.workspaces, ...draftWorkspaces]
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

async function restoreFirstAvailableRecentWorkspace({
  recentEntries,
  draftWorkspaces
}: {
  recentEntries: PersistedRecentEntry[]
  draftWorkspaces: PersistedWorkspaceRecord[]
}): Promise<PersistedWorkspaceRecord | null> {
  for (const entry of recentEntries) {
    const workspace = await restoreWorkspaceFromReference({
      reference: {
        workspaceRootPath: entry.rootPath,
        activeSourceFilePath:
          entry.documentFileNavigationPolicy?.focusFilePath ?? entry.mainFilePath,
        entry
      },
      draftWorkspaces
    })
    if (workspace) {
      return workspace
    }
  }
  return draftWorkspaces[0] ?? null
}

async function restoreWorkspaceFromReference({
  reference,
  draftWorkspaces
}: {
  reference: PersistedWorkspaceSessionReference
  draftWorkspaces: PersistedWorkspaceRecord[]
}): Promise<PersistedWorkspaceRecord | null> {
  const { entry } = reference
  const workspace = entry.kind === 'untitled'
    ? draftWorkspaces.find((candidate) => candidate.rootPath === reference.workspaceRootPath) ?? null
    : entry.kind === 'file' && entry.mainFilePath
      ? await createWorkspaceRecordFromTypstFile(entry.mainFilePath)
      : await createWorkspaceRecordFromFolder(
          reference.workspaceRootPath,
          entry.mainFilePath,
          reference.activeSourceFilePath ? [reference.activeSourceFilePath] : []
        )
  if (!workspace) {
    return null
  }
  const activeSourceFilePath =
    reference.activeSourceFilePath && workspace.files[reference.activeSourceFilePath]
      ? reference.activeSourceFilePath
      : workspace.mainFilePath
  return {
    ...workspace,
    activeSourceFilePath,
    ...(entry.documentFileNavigationPolicy
      ? { documentFileNavigationPolicy: entry.documentFileNavigationPolicy }
      : {})
  }
}

export async function readPersistedDraftWorkspace(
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
      const bytes = await readFile(entry.storagePath)
      const text = decodeEditableUtf8Text(bytes, entry.virtualPath)
      if (text !== null) {
        files[entry.virtualPath] = {
          path: entry.virtualPath,
          contents: text
        }
        continue
      }

      resources[entry.virtualPath] = {
        path: entry.virtualPath,
        kind: createWorkspaceResourceKind(entry.virtualPath) ?? 'other',
        contentsBase64: bytes.toString('base64')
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

export function createDraftIdFromRootPath(rootPath: string): string {
  const normalizedRootPath = normalizePath(rootPath)
  const draftId = normalizedRootPath.slice('/drafts/'.length).split('/').filter(Boolean)[0]

  return sanitizeDraftId(draftId ?? 'draft')
}

export function createDraftDirectoryPath(draftsDirPath: string, draftId: string): string {
  return join(draftsDirPath, sanitizeDraftId(draftId))
}

function createPersistedDraftFile({
  workspace,
  session,
  draftsDirPath
}: {
  workspace: PersistableDraftWorkspaceRecord
  session: Pick<WorkspaceSessionSaveRequest, 'updatedAt' | 'recentEntries'>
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

function normalizePath(path: string): string {
  return path.replace(/\\/gu, '/').replace(/\/+$/u, '') || '/'
}

export function isUntitledDraftRootPath(rootPath: string): boolean {
  const normalizedRootPath = normalizePath(rootPath)
  return normalizedRootPath.startsWith('/drafts/')
}

export function createDraftStoragePath({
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
  session: Pick<PersistedWorkspaceSession, 'recentEntries'>
}): string {
  return createDraftTitle({ workspace, session }) ?? 'Untitled'
}

function createDraftTitle({
  workspace,
  session
}: {
  workspace: PersistedWorkspaceRecord
  session: Pick<PersistedWorkspaceSession, 'recentEntries'>
}): string | null {
  const existingEntry = session.recentEntries.find(
    (entry: PersistedRecentEntry) =>
      entry.kind === 'untitled' &&
      entry.rootPath === workspace.rootPath &&
      entry.mainFilePath === workspace.mainFilePath
  )

  if (!existingEntry || existingEntry.label === 'Untitled') {
    return null
  }

  return existingEntry.label
}

function comparePath(left: string, right: string): number {
  return left.localeCompare(right, 'en')
}

function sanitizeDraftId(draftId: string): string {
  return draftId.replace(/[^0-9A-Za-z_-]/gu, '-').replace(/-+/gu, '-') || 'draft'
}
