import { copyWorkspaceEntryModes } from '@tylina/editor-host/workspace-entry-modes'
import { extname } from 'node:path'

import type {
  DocumentFileNavigationPolicy,
  DocumentFileVisibility,
  PersistedRecentEntry,
  PersistedWorkspaceRecord,
  PersistedWorkspaceSession,
  PersistedWorkspaceSessionReference,
  WorkspaceSessionSaveRequest
} from '@tylina/editor-host/workspace-persistence'
import { WORKSPACE_RECENT_ENTRY_LIMIT } from '@tylina/editor-host/workspace-persistence'

export interface PersistedWorkspaceSettingsFile {
  version: 1 | 2
  updatedAt: number
  sidebarCollapsed: boolean
  currentWorkspaceRootPath: string
  activeSourceFilePath: string | null
  mode: PersistedWorkspaceSession['mode']
  currentWorkspace?: PersistedWorkspaceSessionReference
}

export interface PersistedWorkspaceRecentFile {
  version: 1 | 2
  updatedAt: number
  recentEntries: PersistedRecentEntry[]
  workspaces: PersistedWorkspaceRecord[]
}

export interface PersistedDraftMetadata {
  version: 1
  kind: 'untitled'
  rootPath: string
  mainFilePath: string | null
  activeSourceFilePath: string | null
  label: string
  title: string | null
  updatedAt: number
}

export function parsePersistedWorkspaceSettings(
  text: string
): PersistedWorkspaceSettingsFile {
  const value = JSON.parse(text)
  if (!isRecord(value) || (value.version !== 1 && value.version !== 2)) {
    throw new Error('Invalid Tylina workspace settings version')
  }

  const currentWorkspace = value.version === 2
    ? normalizeWorkspaceSessionReference(value.currentWorkspace)
    : null
  if (value.version === 2 && !currentWorkspace) {
    throw new Error('Invalid Tylina workspace settings: missing current workspace')
  }

  return {
    version: value.version,
    updatedAt: asFiniteNumber(value.updatedAt) ?? Date.now(),
    sidebarCollapsed: typeof value.sidebarCollapsed === 'boolean' ? value.sidebarCollapsed : true,
    currentWorkspaceRootPath:
      currentWorkspace?.workspaceRootPath ??
      asString(value.currentWorkspaceRootPath) ??
      '/drafts/recovered',
    activeSourceFilePath:
      currentWorkspace?.activeSourceFilePath ??
      asString(value.activeSourceFilePath) ??
      '/drafts/recovered/main.typ',
    mode: value.mode === 'split' ? 'split' : 'document',
    ...(currentWorkspace ? { currentWorkspace } : {})
  }
}

export function parsePersistedWorkspaceRecent(text: string): PersistedWorkspaceRecentFile {
  const value = JSON.parse(text)
  if (!isRecord(value) || (value.version !== 1 && value.version !== 2)) {
    throw new Error('Invalid Tylina workspace recent version')
  }

  return {
    version: value.version,
    updatedAt: asFiniteNumber(value.updatedAt) ?? Date.now(),
    recentEntries: asArray(value.recentEntries)
      .map(normalizeRecentEntry)
      .filter((entry): entry is PersistedRecentEntry => Boolean(entry))
      .sort((left, right) => right.updatedAt - left.updatedAt)
      .slice(0, WORKSPACE_RECENT_ENTRY_LIMIT),
    workspaces: value.version === 1 ? asArray(value.workspaces)
      .map(normalizeWorkspaceRecord)
      .filter((workspace): workspace is PersistedWorkspaceRecord => Boolean(workspace)) : []
  }
}

export function normalizeWorkspaceSessionSaveRequest(
  value: unknown
): WorkspaceSessionSaveRequest {
  if (isRecord(value) && value.version === 2) {
    const currentWorkspace = normalizeWorkspaceSessionReference(value.currentWorkspace)
    if (!currentWorkspace) {
      throw new Error('Invalid Tylina workspace session save request')
    }
    const draftWorkspace = normalizeWorkspaceRecord(value.draftWorkspace)
    const draftBaseline = normalizeWorkspaceRecord(value.draftBaseline)
    return {
      version: 2,
      updatedAt: asFiniteNumber(value.updatedAt) ?? Date.now(),
      sidebarCollapsed: typeof value.sidebarCollapsed === 'boolean' ? value.sidebarCollapsed : true,
      mode: value.mode === 'split' ? 'split' : 'document',
      currentWorkspace,
      ...(draftWorkspace && currentWorkspace.entry.kind === 'untitled'
        ? { draftWorkspace }
        : {}),
      ...(draftWorkspace &&
        draftBaseline?.rootPath === draftWorkspace.rootPath &&
        currentWorkspace.entry.kind === 'untitled'
        ? { draftBaseline }
        : {}),
      recentEntries: asArray(value.recentEntries)
        .map(normalizeRecentEntry)
        .filter((entry): entry is PersistedRecentEntry => Boolean(entry))
        .sort((left, right) => right.updatedAt - left.updatedAt)
        .slice(0, WORKSPACE_RECENT_ENTRY_LIMIT)
    }
  }

  const session = normalizePersistedWorkspaceSession(value)
  const currentWorkspace =
    session.workspaces.find(
      (workspace) => workspace.rootPath === session.currentWorkspaceRootPath
    ) ?? session.workspaces[0]
  const entry = currentWorkspace
    ? session.recentEntries.find((candidate) =>
        (
          !session.currentRecentEntryKind ||
          candidate.kind === session.currentRecentEntryKind
        ) &&
        isRecentEntryForWorkspace(candidate, currentWorkspace)
      )
    : null
  if (!currentWorkspace || !entry) {
    throw new Error('Invalid Tylina workspace session: missing current recent entry')
  }
  return {
    version: 2,
    updatedAt: session.updatedAt,
    sidebarCollapsed: session.sidebarCollapsed,
    mode: session.mode,
    currentWorkspace: {
      workspaceRootPath: currentWorkspace.rootPath,
      activeSourceFilePath: currentWorkspace.activeSourceFilePath,
      entry
    },
    ...(entry.kind === 'untitled' ? { draftWorkspace: currentWorkspace } : {}),
    recentEntries: session.recentEntries
  }
}

export function parsePersistedDraftMetadata(text: string): PersistedDraftMetadata {
  const value = JSON.parse(text)
  if (
    !isRecord(value) ||
    value.version !== 1 ||
    value.kind !== 'untitled' ||
    !asString(value.rootPath) ||
    (value.mainFilePath !== null && !asString(value.mainFilePath))
  ) {
    throw new Error('Invalid Tylina draft metadata')
  }

  return {
    version: 1,
    kind: 'untitled',
    rootPath: asString(value.rootPath) ?? '/drafts/recovered',
    mainFilePath: asNullableString(value.mainFilePath),
    activeSourceFilePath:
      asString(value.activeSourceFilePath) ??
      asNullableString(value.mainFilePath),
    label: asString(value.label) ?? asString(value.title) ?? 'Untitled',
    title: asNullableString(value.title),
    updatedAt: asFiniteNumber(value.updatedAt) ?? Date.now()
  }
}

export function normalizePersistedWorkspaceSession(
  value: unknown
): PersistedWorkspaceSession {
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
  const requestedActiveSourceFilePath = asString(value.activeSourceFilePath)
  const activeSourceFilePath =
    requestedActiveSourceFilePath && currentWorkspace.files[requestedActiveSourceFilePath]
      ? requestedActiveSourceFilePath
      : currentWorkspace.activeSourceFilePath &&
          currentWorkspace.files[currentWorkspace.activeSourceFilePath]
        ? currentWorkspace.activeSourceFilePath
        : currentWorkspace.mainFilePath &&
            currentWorkspace.files[currentWorkspace.mainFilePath]
          ? currentWorkspace.mainFilePath
          : null

  return {
    version: 1,
    updatedAt: asFiniteNumber(value.updatedAt) ?? Date.now(),
    sidebarCollapsed: typeof value.sidebarCollapsed === 'boolean' ? value.sidebarCollapsed : true,
    currentWorkspaceRootPath: currentWorkspace.rootPath,
    ...normalizeRecentEntryKind(value.currentRecentEntryKind),
    activeSourceFilePath,
    mode: value.mode === 'split' ? 'split' : 'document',
    workspaces,
    recentEntries: asArray(value.recentEntries)
      .map(normalizeRecentEntry)
      .filter((entry): entry is PersistedRecentEntry => Boolean(entry))
      .sort((left, right) => right.updatedAt - left.updatedAt)
      .slice(0, WORKSPACE_RECENT_ENTRY_LIMIT)
  }
}

function normalizeRecentEntryKind(
  value: unknown
): { currentRecentEntryKind: PersistedRecentEntry['kind'] } | Record<string, never> {
  return value === 'untitled' || value === 'workspace' || value === 'file'
    ? { currentRecentEntryKind: value }
    : {}
}

export function normalizeWorkspaceRecord(value: unknown): PersistedWorkspaceRecord | null {
  if (!isRecord(value)) {
    return null
  }

  const rootPath = asString(value.rootPath)
  const mainFilePath = asNullableString(value.mainFilePath)
  if (!rootPath) {
    return null
  }

  const files = normalizeFiles(value.files)
  if (mainFilePath && (!mainFilePath.endsWith('.typ') || !files[mainFilePath])) {
    return null
  }
  const activeSourceFilePath = asString(value.activeSourceFilePath)
  const normalizedActiveSourceFilePath =
    activeSourceFilePath && files[activeSourceFilePath] ? activeSourceFilePath : mainFilePath
  const folders = asArray(value.folders)
    .map(asString)
    .filter((path): path is string => Boolean(path))
  const requestedFilePaths = asArray(value.filePaths)
    .map(asString)
    .filter((path): path is string => Boolean(path))
  const filePaths = Array.from(new Set([
    ...requestedFilePaths,
    ...Object.keys(files)
  ])).sort((left, right) => left.localeCompare(right, 'en'))
  const diskRevision = asString(value.diskRevision)
  let entryModes: Record<string, number> | undefined
  if (value.entryModes !== undefined) {
    if (!isRecord(value.entryModes)) return null
    try { entryModes = { ...copyWorkspaceEntryModes(rootPath, value.entryModes as Record<string, number>) } }
    catch { return null }
  }

  return {
    rootPath,
    mainFilePath,
    ...(value.rootAccess === 'filesystem' ? { rootAccess: 'filesystem' as const } : {}),
    ...(diskRevision ? { diskRevision } : {}),
    activeSourceFilePath: normalizedActiveSourceFilePath,
    ...normalizeDocumentFileNavigationPolicy(
      value.documentFileNavigationPolicy,
      Object.fromEntries(filePaths.map((path) => [path, files[path] ?? { path, contents: '' }]))
    ),
    ...(requestedFilePaths.length > 0 ? { filePaths } : {}),
    ...(Array.isArray(value.folders) ? { folders } : {}),
    ...(entryModes ? { entryModes } : {}),
    files,
    resources: normalizeResources(value.resources)
  }
}

function normalizeDocumentFileNavigationPolicy(
  value: unknown,
  files?: PersistedWorkspaceRecord['files']
): { documentFileNavigationPolicy?: DocumentFileNavigationPolicy } {
  if (!isRecord(value)) {
    return {}
  }

  const typstFilePaths = files
    ? new Set(Object.keys(files).filter((filePath) => filePath.endsWith('.typ')))
    : null
  const requestedFocusFilePath = asString(value.focusFilePath)
  const focusFilePath =
    requestedFocusFilePath &&
    requestedFocusFilePath.endsWith('.typ') &&
    (!typstFilePaths || typstFilePaths.has(requestedFocusFilePath))
      ? requestedFocusFilePath
      : null
  const visibilityOverrides: Record<string, DocumentFileVisibility> = {}
  if (isRecord(value.visibilityOverrides)) {
    for (const [filePath, visibility] of Object.entries(value.visibilityOverrides)) {
      if (
        filePath.endsWith('.typ') &&
        (!typstFilePaths || typstFilePaths.has(filePath)) &&
        (filePath !== focusFilePath || visibility === 'visible') &&
        (visibility === 'visible' || visibility === 'invisible')
      ) {
        visibilityOverrides[filePath] = visibility
      }
    }
  }

  return {
    documentFileNavigationPolicy: { focusFilePath, visibilityOverrides }
  }
}

export function normalizeRecentEntry(value: unknown): PersistedRecentEntry | null {
  if (!isRecord(value)) {
    return null
  }

  const kind = value.kind
  const rootPath = asString(value.rootPath)
  const mainFilePath = asNullableString(value.mainFilePath)
  const label = asString(value.label)
  if (
    (kind !== 'untitled' && kind !== 'workspace' && kind !== 'file') ||
    !rootPath ||
    !label
  ) {
    return null
  }

  if (kind === 'file' && !mainFilePath) {
    return null
  }

  return {
    kind,
    rootPath,
    mainFilePath,
    ...normalizeDocumentFileNavigationPolicy(value.documentFileNavigationPolicy),
    label,
    ...(typeof value.contentSummary === 'string'
      ? { contentSummary: value.contentSummary }
      : {}),
    updatedAt: asFiniteNumber(value.updatedAt) ?? Date.now()
  }
}

function normalizeWorkspaceSessionReference(
  value: unknown
): PersistedWorkspaceSessionReference | null {
  if (!isRecord(value)) {
    return null
  }
  const workspaceRootPath = asString(value.workspaceRootPath)
  const entry = normalizeRecentEntry(value.entry)
  if (!workspaceRootPath || !entry) {
    return null
  }
  return {
    workspaceRootPath,
    activeSourceFilePath: asNullableString(value.activeSourceFilePath),
    entry
  }
}

function isRecentEntryForWorkspace(
  entry: PersistedRecentEntry,
  workspace: PersistedWorkspaceRecord
): boolean {
  if (entry.kind === 'file') {
    return entry.mainFilePath === workspace.mainFilePath
  }
  return entry.rootPath === workspace.rootPath
}

export function createTypstSourceSummary(source: string | undefined): string | null {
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

export function createWorkspaceResourceKind(
  path: string
): PersistedWorkspaceRecord['resources'][string]['kind'] | null {
  const extension = extname(path).toLowerCase()
  if (
    extension === '.svg' ||
    extension === '.avif' ||
    extension === '.bmp' ||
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

export function isNodeErrorCode(error: unknown, code: string): boolean {
  return isRecord(error) && error.code === code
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

function asNullableString(value: unknown): string | null {
  return value === null ? null : asString(value)
}

function asFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
