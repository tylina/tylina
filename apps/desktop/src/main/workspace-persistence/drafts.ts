import { createNodeWorkspaceFileSystem, WorkspaceVersionConflict } from '@tylina/node-runtime/workspace'
import { createWorkspacePathRelative } from '@tylina/editor-host/workspace-path'
import { lstat, readFile, readdir, realpath } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import type {
  PersistedRecentEntry,
  PersistedWorkspaceRecord,
  PersistedWorkspaceSession,
  PersistedWorkspaceSessionReference,
  WorkspaceMainFileRestoreResult,
  WorkspaceSessionSaveRequest
} from '@tylina/editor-host/workspace-persistence'
import {
  createVirtualWorkspacePath,
  createVirtualWorkspaceRelativePath,
  isPersistedDraftWorkspaceRootPath,
  readPersistedDraftWorkspaceId
} from '@tylina/editor-host/virtual-workspace-path'
import {
  createWorkspaceResourceKind,
  normalizePersistedWorkspaceSession,
  parsePersistedDraftMetadata,
  type PersistedDraftMetadata,
  type PersistedWorkspaceRecentFile,
  type PersistedWorkspaceSettingsFile
} from './normalization'
import { decodeEditableUtf8Text } from '@tylina/editor-host/workspace-text-content'
import {
  createWorkspaceRecordFromFolder,
  createWorkspaceRecordFromTypstFile
} from './workspace-record'
import { mergeRecoveredWorkspace } from './recovery-workspace'
import { writeDraftContents, draftFileHash, type DraftStorageBaseline } from './draft-writer'
import {
  writeNewAtomicTextFile
} from './atomic-file'

export interface PersistedDraftFile {
  dirPath: string
  metadataPath: string
  directories?: string[]
  directoryModes?: Record<string, number>
  files: Array<{
    storagePath: string
    mode?: number
    contents: string
  }>
  resources: Array<{
    storagePath: string
    mode?: number
    contentsBase64: string
  }>
  metadata: PersistedDraftMetadata
}

export type RecoverPersistedWorkspace = (request: {
  rootPath: string
  mainFilePath: string
}) => Promise<PersistedWorkspaceRecord | null>

export type PersistedDraftWriteResult =
  | { status: 'written' | 'unchanged' }
  | { status: 'conflict' }

export async function writePersistedDraftFile(draft: PersistedDraftFile): Promise<void> {
  await writeDraftContents(draft)
}

export async function writePersistedDraftFileIfCurrent({
  draft,
  workspace,
  baseline,
  serviceBaseline
}: {
  draft: PersistedDraftFile
  workspace: PersistedWorkspaceRecord
  baseline: PersistedWorkspaceRecord | null
  serviceBaseline?: PersistedWorkspaceRecord | null
}): Promise<PersistedDraftWriteResult> {
  const storageBaseline: DraftStorageBaseline = { files: new Map(), directories: new Set() }
  const actual = await readPersistedDraftWorkspaceSnapshot({ dirPath: draft.dirPath, requireMainFile: true, storageBaseline })
  const unchanged = actual !== null && arePersistedDraftContentsEqual(actual, workspace)
  if (unchanged || (
    (
      actual === null &&
      storageBaseline.files.size === 0 &&
      baseline === null &&
      !serviceBaseline
    ) ||
    (
      actual !== null &&
      (
        (
          baseline !== null &&
          arePersistedDraftContentsEqual(actual, baseline)
        ) ||
        (
          serviceBaseline != null &&
          arePersistedDraftContentsEqual(actual, serviceBaseline)
        )
      )
    )
  )) {
    try { await writeDraftContents(draft, storageBaseline) }
    catch (error) {
      if (error instanceof WorkspaceVersionConflict) return { status: 'conflict' }
      throw error
    }
    return { status: unchanged ? 'unchanged' : 'written' }
  }
  return { status: 'conflict' }
}

export async function restoreMissingPersistedDraftMainFile({
  draftsDirPath,
  workspace,
  baseline
}: {
  draftsDirPath: string
  workspace: PersistedWorkspaceRecord
  baseline: PersistedWorkspaceRecord
}): Promise<WorkspaceMainFileRestoreResult> {
  const draftId = readPersistedDraftWorkspaceId(workspace.rootPath)
  const mainFilePath = workspace.mainFilePath
  const mainFile = mainFilePath ? workspace.files[mainFilePath] : null
  if (
    !draftId ||
    !mainFilePath ||
    !mainFile ||
    baseline.rootPath !== workspace.rootPath ||
    baseline.mainFilePath !== mainFilePath ||
    !baseline.files[mainFilePath]
  ) {
    throw new Error('Draft main file recovery requires a matching Draft baseline')
  }

  const dirPath = createDraftDirectoryPath(draftsDirPath, draftId)
  const storagePath = createDraftStoragePath({
    dirPath,
    rootPath: workspace.rootPath,
    virtualPath: mainFilePath
  })
  const metadata = await lstat(join(dirPath, 'metadata.json')).catch(() => null)
  if (!storagePath || !metadata?.isFile()) {
    return { status: 'parent-missing', paths: [workspace.rootPath] }
  }
  if (await lstat(storagePath).catch(() => null)) {
    return { status: 'conflict', paths: [mainFilePath] }
  }

  try {
    const writeStatus = await writeNewAtomicTextFile(storagePath, mainFile.contents)
    if (writeStatus === 'exists') {
      return { status: 'conflict', paths: [mainFilePath] }
    }
    if (writeStatus === 'parent-missing') {
      return { status: 'parent-missing', paths: [workspace.rootPath] }
    }
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      ['EACCES', 'EPERM', 'EROFS'].includes(String(error.code))
    ) {
      return { status: 'read-only', paths: [mainFilePath] }
    }
    throw error
  }

  const restored = await readPersistedDraftWorkspace(dirPath)
  if (!restored) {
    throw new Error('Restored Draft could not be read back from disk')
  }
  return { status: 'restored', workspace: restored }
}

function arePersistedDraftContentsEqual(
  left: PersistedWorkspaceRecord,
  right: PersistedWorkspaceRecord
): boolean {
  if (
    left.rootPath !== right.rootPath ||
    left.mainFilePath !== right.mainFilePath ||
    !areSamePaths(draftFolderPaths(left), draftFolderPaths(right))
  ) {
    return false
  }
  const leftFilePaths = Object.keys(left.files).sort()
  const rightFilePaths = Object.keys(right.files).sort()
  if (!areSamePaths(leftFilePaths, rightFilePaths)) return false
  if (leftFilePaths.some((path) =>
    left.files[path]?.contents !== right.files[path]?.contents
  )) {
    return false
  }
  const leftResourcePaths = Object.keys(left.resources).sort()
  const rightResourcePaths = Object.keys(right.resources).sort()
  return (
    areSamePaths(leftResourcePaths, rightResourcePaths) &&
    leftResourcePaths.every((path) =>
      left.resources[path]?.kind === right.resources[path]?.kind &&
      left.resources[path]?.contentsBase64 === right.resources[path]?.contentsBase64
    )
  )
}

function areSamePaths(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length &&
    left.every((path, index) => path === right[index])
}

function draftFolderPaths(workspace: PersistedWorkspaceRecord): string[] {
  const folders = new Set(workspace.folders ?? [])
  for (const path of [...Object.keys(workspace.files), ...Object.keys(workspace.resources), ...(workspace.filePaths ?? [])]) {
    const local = createVirtualWorkspaceRelativePath({ rootPath: workspace.rootPath, path })
    if (!local) continue
    const parts = local.split('/')
    while (parts.length > 1) {
      parts.pop()
      folders.add(createVirtualWorkspacePath({ rootPath: workspace.rootPath, relativePath: parts.join('/') }))
    }
  }
  return [...folders].sort()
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
  const drafts = request.draftWorkspace && isUntitledDraftRootPath(request.draftWorkspace.rootPath)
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
  draftsDirPath,
  recoverWorkspace = async () => null
}: {
  settings: PersistedWorkspaceSettingsFile
  recent: PersistedWorkspaceRecentFile
  draftsDirPath: string
  recoverWorkspace?: RecoverPersistedWorkspace
}): Promise<PersistedWorkspaceSession | null> {
  const draftWorkspaces = await readPersistedUntitledDraftWorkspace(draftsDirPath)
  if (settings.version === 2 && settings.currentWorkspace) {
    const requestedWorkspace = await restoreWorkspaceFromReference({
      reference: settings.currentWorkspace,
      draftWorkspaces,
      recoverWorkspace
    })
    const currentWorkspace = requestedWorkspace ??
      await restoreFirstAvailableRecentWorkspace({
        recentEntries: recent.recentEntries,
        draftWorkspaces,
        recoverWorkspace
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
      ...(requestedWorkspace
        ? { currentRecentEntryKind: settings.currentWorkspace.entry.kind }
        : {}),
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
  draftWorkspaces,
  recoverWorkspace
}: {
  recentEntries: PersistedRecentEntry[]
  draftWorkspaces: PersistedWorkspaceRecord[]
  recoverWorkspace: RecoverPersistedWorkspace
}): Promise<PersistedWorkspaceRecord | null> {
  for (const entry of recentEntries) {
    const workspace = await restoreWorkspaceFromReference({
      reference: {
        workspaceRootPath:
          entry.kind === 'file' && entry.mainFilePath
            ? dirname(entry.mainFilePath)
            : entry.rootPath,
        activeSourceFilePath:
          entry.documentFileNavigationPolicy?.focusFilePath ?? entry.mainFilePath,
        entry
      },
      draftWorkspaces,
      recoverWorkspace
    })
    if (workspace) {
      return workspace
    }
  }
  return draftWorkspaces[0] ?? null
}

async function restoreWorkspaceFromReference({
  reference,
  draftWorkspaces,
  recoverWorkspace
}: {
  reference: PersistedWorkspaceSessionReference
  draftWorkspaces: PersistedWorkspaceRecord[]
  recoverWorkspace: RecoverPersistedWorkspace
}): Promise<PersistedWorkspaceRecord | null> {
  const { entry } = reference
  const diskWorkspace = entry.kind === 'untitled'
    ? draftWorkspaces.find((candidate) => candidate.rootPath === reference.workspaceRootPath) ?? null
    : entry.kind === 'file' && entry.mainFilePath
      ? await createWorkspaceRecordFromTypstFile(entry.mainFilePath)
      : await createWorkspaceRecordFromFolder(
          reference.workspaceRootPath,
          entry.mainFilePath,
          reference.activeSourceFilePath ? [reference.activeSourceFilePath] : []
        )
  const recoveredWorkspace =
    entry.mainFilePath &&
    (
      !diskWorkspace ||
      !diskWorkspace.files[entry.mainFilePath]
    )
      ? await recoverWorkspace({
          rootPath: reference.workspaceRootPath,
          mainFilePath: entry.mainFilePath
        })
      : null
  const workspace =
    recoveredWorkspace &&
    recoveredWorkspace.rootPath === reference.workspaceRootPath &&
    (
      !entry.mainFilePath ||
      (
        recoveredWorkspace.mainFilePath === entry.mainFilePath &&
        Boolean(recoveredWorkspace.files[entry.mainFilePath])
      )
    )
      ? mergeRecoveredWorkspace({
          recovered: recoveredWorkspace,
          disk: diskWorkspace
        })
      : diskWorkspace
  if (
    !workspace ||
    workspace.rootPath !== reference.workspaceRootPath ||
    (
      entry.mainFilePath &&
      (
        workspace.mainFilePath !== entry.mainFilePath ||
        !workspace.files[entry.mainFilePath]
      )
    )
  ) {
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
  return readPersistedDraftWorkspaceSnapshot({
    dirPath,
    requireMainFile: true
  })
}

async function readPersistedDraftWorkspaceSnapshot({
  dirPath,
  requireMainFile,
  storageBaseline
}: {
  dirPath: string
  requireMainFile: boolean
  storageBaseline?: DraftStorageBaseline
}): Promise<PersistedWorkspaceRecord | null> {
  try {
    const metadataPath = join(dirPath, 'metadata.json'), metadataBytes = await readFile(metadataPath)
    storageBaseline?.files.set(metadataPath, draftFileHash(metadataBytes))
    const metadata = parsePersistedDraftMetadata(metadataBytes.toString('utf8'))
    const folders: string[] = []
    const entries = await scanPersistedDraftFolder({
      dirPath,
      rootPath: metadata.rootPath,
      folders
    })
    const files: PersistedWorkspaceRecord['files'] = {}
    const resources: PersistedWorkspaceRecord['resources'] = {}, entryModes: Record<string, number> = {}
    const filesystem = createNodeWorkspaceFileSystem(await realpath(dirPath))
    for (const path of folders) {
      const relative = createWorkspacePathRelative({ rootPath: metadata.rootPath, path })
      if (!relative) throw new Error('Draft directory escapes its workspace')
      const entry = await filesystem.stat(relative)
      if (entry?.kind !== 'directory') throw new Error('Draft directory disappeared while being read')
      storageBaseline?.directories.add(join(dirPath, relative))
      if (entry.mode !== undefined) entryModes[path] = entry.mode
    }
    for (const entry of entries) {
      const relative = createWorkspacePathRelative({ rootPath: metadata.rootPath, path: entry.virtualPath })
      if (!relative) throw new Error('Draft file escapes its workspace')
      const file = await filesystem.readFile(relative)
      if (!file) throw new Error('Draft file disappeared while being read')
      const bytes = Buffer.from(file.bytes)
      storageBaseline?.files.set(entry.storagePath, draftFileHash(bytes))
      if (file.mode !== undefined) entryModes[entry.virtualPath] = file.mode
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

    if (requireMainFile && metadata.mainFilePath !== null && !files[metadata.mainFilePath]) {
      return null
    }

    return {
      rootPath: metadata.rootPath, entryModes,
      ...(folders.length ? { folders } : {}),
      mainFilePath: metadata.mainFilePath,
      activeSourceFilePath: metadata.activeSourceFilePath && files[metadata.activeSourceFilePath]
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
  return sanitizeDraftId(readPersistedDraftWorkspaceId(rootPath) ?? 'draft')
}

export function createDraftDirectoryPath(draftsDirPath: string, draftId: string): string {
  return join(draftsDirPath, sanitizeDraftId(draftId))
}

export function createPersistedDraftFile({
  workspace,
  session,
  draftsDirPath
}: {
  workspace: PersistedWorkspaceRecord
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
    return storagePath ? [{ storagePath, contents: file.contents, mode: workspace.entryModes?.[file.path] }] : []
  })
  const resources = Object.values(workspace.resources).flatMap((resource) => {
    const storagePath = createDraftStoragePath({
      dirPath,
      rootPath: workspace.rootPath,
      virtualPath: resource.path
    })
    return storagePath && resource.contentsBase64 !== undefined
      ? [{ storagePath, contentsBase64: resource.contentsBase64, mode: workspace.entryModes?.[resource.path] }]
      : []
  })

  return {
    dirPath,
    metadataPath: join(dirPath, 'metadata.json'),
    directoryModes: Object.fromEntries((workspace.folders ?? []).flatMap(path => {
      const storagePath = createDraftStoragePath({ dirPath, rootPath: workspace.rootPath, virtualPath: path })
      const mode = workspace.entryModes?.[path]
      return storagePath && mode !== undefined ? [[storagePath, mode]] : []
    })),
    directories: (workspace.folders ?? []).flatMap(virtualPath => {
      const storagePath = createDraftStoragePath({ dirPath, rootPath: workspace.rootPath, virtualPath })
      return storagePath ? [storagePath] : []
    }),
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
      const workspace = await readPersistedDraftWorkspaceSnapshot({
        dirPath,
        requireMainFile: false
      })
      if (workspace) {
        draftWorkspaces.push(workspace)
      }
    }
    return draftWorkspaces
  } catch {
    return []
  }
}

export function isUntitledDraftRootPath(rootPath: string): boolean {
  return isPersistedDraftWorkspaceRootPath(rootPath)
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
  const relativePath = createVirtualWorkspaceRelativePath({
    rootPath,
    path: virtualPath
  })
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
  rootPath,
  folders
}: {
  dirPath: string
  rootPath: string
  folders: string[]
}): Promise<PersistedDraftFolderEntry[]> {
  const entries: PersistedDraftFolderEntry[] = []
  await scanPersistedDraftFolderInto({
    dirPath,
    rootPath,
    relativeParts: [],
    entries,
    folders
  })
  return entries.sort((left, right) => comparePath(left.virtualPath, right.virtualPath))
}

async function scanPersistedDraftFolderInto({
  dirPath,
  rootPath,
  relativeParts,
  entries,
  folders
}: {
  dirPath: string
  rootPath: string
  relativeParts: string[]
  entries: PersistedDraftFolderEntry[]
  folders: string[]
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
      folders.push(createVirtualWorkspacePath({ rootPath, relativePath: nextRelativeParts.join('/') }))
      await scanPersistedDraftFolderInto({
        dirPath,
        rootPath,
        relativeParts: nextRelativeParts,
        entries,
        folders
      })
      continue
    }

    if (!entry.isFile()) {
      continue
    }

    entries.push({
      storagePath: join(dirPath, ...nextRelativeParts),
      virtualPath: createVirtualWorkspacePath({
        rootPath,
        relativePath: nextRelativeParts.join('/')
      })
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
