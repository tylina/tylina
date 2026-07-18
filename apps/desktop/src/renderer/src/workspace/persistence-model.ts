import { createWorkspaceState, type WorkspaceState } from '@tylina/document-intelligence'

import type {
  PersistedEditorMode,
  PersistedRecentEntry,
  PersistedWorkspaceOpenResult,
  PersistedWorkspaceRecord,
  PersistedWorkspaceSession,
  WorkspaceSessionSaveRequest
} from '../../../shared/workspace-persistence'
import { WORKSPACE_RECENT_ENTRY_LIMIT } from '../../../shared/workspace-persistence'
import {
  createInitialEditorState,
  createInitialEditorStateFromWorkspace,
  createInitialLoadingEditorState,
  createInitialLoadingEditorStateFromWorkspace,
  normalizeDocumentFileNavigationPolicy,
  type DocumentInteractionScope,
  type EditorState
} from '../editor/state'

export function createPersistedWorkspaceSessionFromEditorState({
  state,
  sidebarCollapsed,
  now = Date.now(),
  recentEntries = [],
  folders
}: {
  state: EditorState
  sidebarCollapsed: boolean
  now?: number
  recentEntries?: PersistedRecentEntry[]
  folders?: string[]
}): PersistedWorkspaceSession {
  const workspaceRecord = createPersistedWorkspaceRecord({
    workspace: state.workspace,
    activeSourceFilePath: state.activeSourceFilePath,
    documentFileNavigationPolicy: state.documentFileNavigationPolicy,
    folders
  })
  const currentRecentEntry = createCurrentRecentEntry({
    record: workspaceRecord,
    recentEntries,
    updatedAt: now
  })

  return {
    version: 1,
    updatedAt: now,
    sidebarCollapsed,
    currentWorkspaceRootPath: state.workspace.rootPath,
    activeSourceFilePath: state.activeSourceFilePath,
    mode: createPersistedEditorMode(state.mode),
    workspaces: [workspaceRecord],
    recentEntries: mergePersistedRecentEntries([currentRecentEntry, ...recentEntries])
  }
}

export function createWorkspaceSessionSaveRequest(
  session: PersistedWorkspaceSession
): WorkspaceSessionSaveRequest {
  const currentWorkspace =
    session.workspaces.find(
      (workspace) => workspace.rootPath === session.currentWorkspaceRootPath
    ) ?? session.workspaces[0]
  if (!currentWorkspace) {
    throw new Error('Cannot save a workspace session without a current workspace')
  }
  const entry =
    session.recentEntries.find((candidate) =>
      isRecentEntryForWorkspaceRecord(candidate, currentWorkspace)
    ) ?? createRecentEntryFromWorkspaceRecord(currentWorkspace, session.updatedAt)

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
    ...(isUntitledDraftRootPath(currentWorkspace.rootPath)
      ? { draftWorkspace: currentWorkspace }
      : {}),
    recentEntries: session.recentEntries
  }
}

export function createPersistedWorkspaceSessionFromBrowsingWorkspaceRecord({
  record,
  sidebarCollapsed,
  mode,
  now = Date.now(),
  recentEntries = []
}: {
  record: PersistedWorkspaceRecord
  sidebarCollapsed: boolean
  mode: PersistedEditorMode
  now?: number
  recentEntries?: PersistedRecentEntry[]
}): PersistedWorkspaceSession {
  const currentRecentEntry = createCurrentRecentEntry({
    record,
    recentEntries,
    updatedAt: now
  })

  return {
    version: 1,
    updatedAt: now,
    sidebarCollapsed,
    currentWorkspaceRootPath: record.rootPath,
    activeSourceFilePath: record.activeSourceFilePath,
    mode,
    workspaces: [record],
    recentEntries: mergePersistedRecentEntries([currentRecentEntry, ...recentEntries])
  }
}

export function createBrowsingWorkspaceRecordFromPersistedWorkspaceSession(
  session: PersistedWorkspaceSession | null
): PersistedWorkspaceRecord | null {
  if (!session) {
    return null
  }

  const record =
    session.workspaces.find(
      (workspace) => workspace.rootPath === session.currentWorkspaceRootPath
    ) ?? session.workspaces[0]
  return record && record.mainFilePath === null ? record : null
}

export function reconcileWorkspaceFolderSnapshot({
  current,
  previousDisk,
  nextDisk
}: {
  current: PersistedWorkspaceRecord
  previousDisk: PersistedWorkspaceRecord
  nextDisk: PersistedWorkspaceRecord
}): PersistedWorkspaceRecord {
  if (
    current.rootPath !== previousDisk.rootPath ||
    current.rootPath !== nextDisk.rootPath
  ) {
    return current
  }

  const files: PersistedWorkspaceRecord['files'] = {}
  const diskFilePaths = new Set(Object.keys(nextDisk.files))
  const nextWorkspaceFilePaths = new Set(nextDisk.filePaths ?? Object.keys(nextDisk.files))
  for (const [path, diskFile] of Object.entries(nextDisk.files)) {
    const currentFile = current.files[path]
    const previousDiskFile = previousDisk.files[path]
    files[path] =
      currentFile && previousDiskFile && currentFile.contents !== previousDiskFile.contents
        ? { ...currentFile }
        : { ...diskFile }
  }

  for (const [path, currentFile] of Object.entries(current.files)) {
    if (diskFilePaths.has(path)) {
      continue
    }
    if (nextWorkspaceFilePaths.has(path)) {
      files[path] = { ...currentFile }
      continue
    }
    const previousDiskFile = previousDisk.files[path]
    if (!previousDiskFile || currentFile.contents !== previousDiskFile.contents) {
      files[path] = { ...currentFile }
    }
  }

  const mainFilePath = selectExistingWorkspaceFilePath(
    files,
    current.mainFilePath,
    nextDisk.mainFilePath
  )
  const activeSourceFilePath = selectExistingWorkspaceFilePath(
    files,
    current.activeSourceFilePath,
    mainFilePath,
    nextDisk.activeSourceFilePath
  )

  return {
    rootPath: current.rootPath,
    mainFilePath,
    ...(nextDisk.rootAccess ? { rootAccess: nextDisk.rootAccess } : {}),
    ...(nextDisk.diskRevision ? { diskRevision: nextDisk.diskRevision } : {}),
    activeSourceFilePath,
    ...(nextDisk.filePaths ? { filePaths: [...nextDisk.filePaths] } : {}),
    ...createPersistedDocumentFileNavigationPolicy({
      policy: current.documentFileNavigationPolicy,
      filePaths: nextDisk.filePaths ?? Object.keys(files)
    }),
    folders: nextDisk.folders ? [...nextDisk.folders] : undefined,
    files,
    resources: Object.fromEntries(
      Object.entries(nextDisk.resources).map(([path, resource]) => [path, { ...resource }])
    )
  }
}

export function removeDeletedWorkspacePathFromRecord({
  current,
  nextDisk,
  deletedPath
}: {
  current: PersistedWorkspaceRecord
  nextDisk: PersistedWorkspaceRecord
  deletedPath: string
}): PersistedWorkspaceRecord {
  const {
    documentFileNavigationPolicy: currentDocumentFileNavigationPolicy,
    ...currentWithoutDocumentFileNavigationPolicy
  } = current
  const files = Object.fromEntries(
    Object.entries(current.files).filter(([path]) => !isPathAtOrInside(path, deletedPath))
  )
  const filePaths = (current.filePaths ?? Object.keys(current.files)).filter(
    (path) => !isPathAtOrInside(path, deletedPath)
  )
  const mainFilePath =
    nextDisk.mainFilePath && files[nextDisk.mainFilePath] ? nextDisk.mainFilePath : null
  const activeSourceFilePath = selectExistingWorkspaceFilePath(
    files,
    current.activeSourceFilePath,
    nextDisk.activeSourceFilePath,
    mainFilePath
  )

  return {
    ...currentWithoutDocumentFileNavigationPolicy,
    mainFilePath,
    activeSourceFilePath,
    ...createPersistedDocumentFileNavigationPolicy({
      policy: currentDocumentFileNavigationPolicy,
      filePaths
    }),
    ...(current.filePaths ? { filePaths } : {}),
    files
  }
}

function selectExistingWorkspaceFilePath(
  files: PersistedWorkspaceRecord['files'],
  ...paths: Array<string | null>
): string | null {
  return paths.find((path): path is string => Boolean(path && files[path])) ?? null
}

function isPathAtOrInside(path: string, parentPath: string): boolean {
  const normalizedPath = path.replace(/\\/gu, '/').replace(/\/+$/u, '')
  const normalizedParentPath = parentPath.replace(/\\/gu, '/').replace(/\/+$/u, '')
  return normalizedPath === normalizedParentPath || normalizedPath.startsWith(`${normalizedParentPath}/`)
}

export function mergePersistedRecentEntries(
  entries: PersistedRecentEntry[],
  limit = WORKSPACE_RECENT_ENTRY_LIMIT
): PersistedRecentEntry[] {
  const entriesById = new Map<string, PersistedRecentEntry>()
  for (const entry of entries) {
    const id = createRecentEntryId(entry)
    const existingEntry = entriesById.get(id)
    if (!existingEntry || existingEntry.updatedAt < entry.updatedAt) {
      entriesById.set(id, entry)
    }
  }

  return Array.from(entriesById.values())
    .sort(
      (left, right) =>
        right.updatedAt - left.updatedAt || left.label.localeCompare(right.label, 'en')
    )
    .slice(0, limit)
}

export function createPersistedRecentEntryId(entry: {
  kind: PersistedRecentEntry['kind']
  rootPath: string
  mainFilePath: string | null
}): string {
  if (entry.kind === 'workspace') {
    return `${entry.kind}:${entry.rootPath}`
  }

  return `${entry.kind}:${entry.rootPath}:${entry.mainFilePath}`
}

export function removePersistedRecentEntry(
  entries: PersistedRecentEntry[],
  entryToRemove: { kind: PersistedRecentEntry['kind']; rootPath: string; mainFilePath: string | null }
): PersistedRecentEntry[] {
  const idToRemove = createPersistedRecentEntryId(entryToRemove)
  return entries.filter((entry) => createPersistedRecentEntryId(entry) !== idToRemove)
}

export function replacePersistedRecentEntry(
  entries: PersistedRecentEntry[],
  entryToReplace: { kind: PersistedRecentEntry['kind']; rootPath: string; mainFilePath: string | null },
  replacement: PersistedRecentEntry
): PersistedRecentEntry[] {
  return mergePersistedRecentEntries([
    replacement,
    ...removePersistedRecentEntry(entries, entryToReplace)
  ])
}

export function selectNextPersistedRecentEntryAfterRemoval(
  entries: PersistedRecentEntry[],
  entryToRemove: { kind: PersistedRecentEntry['kind']; rootPath: string; mainFilePath: string | null }
): PersistedRecentEntry | null {
  return removePersistedRecentEntry(entries, entryToRemove)[0] ?? null
}

export function filterPersistedRecentEntriesByRemovedIds(
  entries: PersistedRecentEntry[],
  removedEntryIds: ReadonlySet<string>
): PersistedRecentEntry[] {
  if (removedEntryIds.size === 0) {
    return entries
  }

  return entries.filter((entry) => !removedEntryIds.has(createPersistedRecentEntryId(entry)))
}

export function createEditorStateFromPersistedWorkspaceSession(
  session: PersistedWorkspaceSession | null,
  {
    hasDocumentIntelligence
  }: {
    hasDocumentIntelligence: boolean
  }
): EditorState {
  if (!session) {
    return hasDocumentIntelligence ? createInitialLoadingEditorState() : createInitialEditorState()
  }

  const record =
    session.workspaces.find(
      (workspace) => workspace.rootPath === session.currentWorkspaceRootPath
    ) ?? session.workspaces[0]
  const workspace = record ? createWorkspaceFromPersistedRecord(record) : null

  if (!workspace) {
    return hasDocumentIntelligence ? createInitialLoadingEditorState() : createInitialEditorState()
  }

  const documentInteractionScope = createDocumentInteractionScope({
    record,
    recentEntries: session.recentEntries
  })
  const restoredState = hasDocumentIntelligence
    ? createInitialLoadingEditorStateFromWorkspace(workspace, documentInteractionScope)
    : createInitialEditorStateFromWorkspace(workspace, documentInteractionScope)
  const activeSourceFilePath =
    session.activeSourceFilePath && workspace.files[session.activeSourceFilePath]
      ? session.activeSourceFilePath
      : record.activeSourceFilePath && workspace.files[record.activeSourceFilePath]
        ? record.activeSourceFilePath
        : workspace.mainFilePath

  return {
    ...restoredState,
    mode: session.mode,
    activeEditingSurface: session.mode === 'split' ? 'source' : 'document',
    documentFileNavigationPolicy: normalizeDocumentFileNavigationPolicy({
      policy: record.documentFileNavigationPolicy,
      filePaths: Object.keys(workspace.files)
    }),
    activeSourceFilePath
  }
}

export function applyPersistedWorkspaceOpenResultToState({
  result,
  currentState,
  recentEntries,
  sidebarCollapsed,
  hasDocumentIntelligence
}: {
  result: PersistedWorkspaceOpenResult
  currentState: EditorState
  recentEntries: PersistedRecentEntry[]
  sidebarCollapsed: boolean
  hasDocumentIntelligence: boolean
}): {
  state: EditorState
  recentEntries: PersistedRecentEntry[]
  session: PersistedWorkspaceSession
} {
  const nextRecentEntries = mergePersistedRecentEntries([
    result.recentEntry,
    ...recentEntries
  ])
  const shouldKeepCurrentState = isPersistedWorkspaceRecordSameAsCurrentWorkspace(
    result.workspace,
    currentState
  )
  const workspaceRecord = shouldKeepCurrentState
    ? createPersistedWorkspaceRecord({
        workspace: currentState.workspace,
        activeSourceFilePath: currentState.activeSourceFilePath,
        documentFileNavigationPolicy: currentState.documentFileNavigationPolicy
      })
    : result.workspace
  const session: PersistedWorkspaceSession = {
    version: 1,
    updatedAt: result.recentEntry.updatedAt,
    sidebarCollapsed,
    currentWorkspaceRootPath: workspaceRecord.rootPath,
    activeSourceFilePath: workspaceRecord.activeSourceFilePath,
    mode: shouldKeepCurrentState
      ? createPersistedEditorMode(currentState.mode)
      : 'document',
    workspaces: [workspaceRecord],
    recentEntries: nextRecentEntries
  }

  const documentInteractionScope = createDocumentInteractionScopeForRecentEntry(
    result.recentEntry
  )
  const retainedState =
    currentState.documentInteractionScope === documentInteractionScope
      ? currentState
      : { ...currentState, documentInteractionScope }

  return {
    state: shouldKeepCurrentState
      ? retainedState
      : createEditorStateFromPersistedWorkspaceSession(session, {
          hasDocumentIntelligence
        }),
    recentEntries: nextRecentEntries,
    session
  }
}

function isPersistedWorkspaceRecordSameAsCurrentWorkspace(
  record: PersistedWorkspaceRecord,
  state: EditorState
): boolean {
  return (
    record.rootPath === state.workspace.rootPath &&
    record.mainFilePath === state.workspace.mainFilePath &&
    arePersistedWorkspaceFilesEqual(record.files, state.workspace.files) &&
    arePersistedWorkspaceResourcesEqual(record.resources, state.workspace.resources)
  )
}

function arePersistedWorkspaceFilesEqual(
  left: PersistedWorkspaceRecord['files'],
  right: WorkspaceState['files']
): boolean {
  const leftPaths = Object.keys(left).sort()
  const rightPaths = Object.keys(right).sort()
  if (!areStringArraysEqual(leftPaths, rightPaths)) {
    return false
  }

  return leftPaths.every(
    (path) =>
      left[path]?.path === right[path]?.path &&
      left[path]?.contents === right[path]?.contents
  )
}

function arePersistedWorkspaceResourcesEqual(
  left: PersistedWorkspaceRecord['resources'],
  right: WorkspaceState['resources']
): boolean {
  const leftPaths = Object.keys(left).sort()
  const rightPaths = Object.keys(right).sort()
  if (!areStringArraysEqual(leftPaths, rightPaths)) {
    return false
  }

  return leftPaths.every((path) => {
    const leftResource = left[path]
    const rightResource = right[path]
    return (
      leftResource?.path === rightResource?.path &&
      leftResource?.kind === rightResource?.kind &&
      leftResource?.contentsBase64 === rightResource?.contentsBase64
    )
  })
}

function areStringArraysEqual(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

export function createPersistedWorkspaceRecord({
  workspace,
  activeSourceFilePath,
  documentFileNavigationPolicy,
  folders
}: {
  workspace: WorkspaceState
  activeSourceFilePath: string
  documentFileNavigationPolicy?: EditorState['documentFileNavigationPolicy']
  folders?: string[]
}): PersistedWorkspaceRecord {
  return {
    rootPath: workspace.rootPath,
    mainFilePath: workspace.mainFilePath,
    ...(workspace.rootAccess ? { rootAccess: workspace.rootAccess } : {}),
    ...(workspace.diskRevision ? { diskRevision: workspace.diskRevision } : {}),
    activeSourceFilePath,
    ...createPersistedDocumentFileNavigationPolicy({
      policy: documentFileNavigationPolicy,
      filePaths: workspace.filePaths ?? Object.keys(workspace.files)
    }),
    ...(workspace.filePaths ? { filePaths: [...workspace.filePaths] } : {}),
    ...(folders ? { folders: [...folders] } : {}),
    files: Object.fromEntries(
      Object.entries(workspace.files).map(([path, file]) => [
        path,
        { path: file.path, contents: file.contents }
      ])
    ),
    resources: Object.fromEntries(
      Object.entries(workspace.resources).map(([path, resource]) => [
        path,
        { ...resource }
      ])
    )
  }
}

function createPersistedDocumentFileNavigationPolicy({
  policy,
  filePaths
}: {
  policy: EditorState['documentFileNavigationPolicy'] | null | undefined
  filePaths: Iterable<string>
}): Pick<PersistedWorkspaceRecord, 'documentFileNavigationPolicy'> | object {
  const normalized = normalizeDocumentFileNavigationPolicy({ policy, filePaths })
  return normalized.focusFilePath || Object.keys(normalized.visibilityOverrides).length > 0
    ? { documentFileNavigationPolicy: normalized }
    : {}
}

function createWorkspaceFromPersistedRecord(
  record: PersistedWorkspaceRecord
): WorkspaceState | null {
  if (
    !record.mainFilePath ||
    !record.mainFilePath.endsWith('.typ') ||
    !record.files[record.mainFilePath]
  ) {
    return null
  }

  return createWorkspaceState({
    rootPath: record.rootPath,
    mainFilePath: record.mainFilePath,
    rootAccess: record.rootAccess,
    diskRevision: record.diskRevision,
    filePaths: record.filePaths,
    files: Object.fromEntries(
      Object.entries(record.files).map(([path, file]) => [path, file.contents])
    ),
    resources: record.resources
  })
}

function createRecentEntryFromWorkspaceRecord(
  record: PersistedWorkspaceRecord,
  updatedAt: number
): PersistedRecentEntry {
  const isUntitled = isUntitledDraftRootPath(record.rootPath)

  return {
    kind: isUntitled ? 'untitled' : 'workspace',
    rootPath: record.rootPath,
    mainFilePath: record.mainFilePath,
    ...(record.documentFileNavigationPolicy
      ? { documentFileNavigationPolicy: record.documentFileNavigationPolicy }
      : {}),
    label: isUntitled ? 'Untitled' : basename(record.rootPath),
    contentSummary: createTypstSourceSummary(
      record.mainFilePath ? record.files[record.mainFilePath]?.contents : undefined
    ),
    updatedAt
  }
}

function createCurrentRecentEntry({
  record,
  recentEntries,
  updatedAt
}: {
  record: PersistedWorkspaceRecord
  recentEntries: PersistedRecentEntry[]
  updatedAt: number
}): PersistedRecentEntry {
  const existingEntry = recentEntries.find((entry) =>
    isRecentEntryForWorkspaceRecord(entry, record)
  )

  if (existingEntry) {
    const {
      documentFileNavigationPolicy: _existingDocumentFileNavigationPolicy,
      ...existingWithoutDocumentFileNavigationPolicy
    } = existingEntry
    return {
      ...existingWithoutDocumentFileNavigationPolicy,
      mainFilePath: record.mainFilePath,
      ...(record.documentFileNavigationPolicy
        ? { documentFileNavigationPolicy: record.documentFileNavigationPolicy }
        : {}),
      contentSummary: createTypstSourceSummary(
        record.mainFilePath ? record.files[record.mainFilePath]?.contents : undefined
      ),
      updatedAt
    }
  }
  return createRecentEntryFromWorkspaceRecord(record, updatedAt)
}

function isRecentEntryForWorkspaceRecord(
  entry: PersistedRecentEntry,
  record: PersistedWorkspaceRecord
): boolean {
  if (entry.mainFilePath !== record.mainFilePath) {
    if (entry.kind === 'workspace') {
      return entry.rootPath === record.rootPath
    }
    return false
  }

  if (entry.kind === 'file') {
    return entry.rootPath === record.mainFilePath
  }

  return entry.rootPath === record.rootPath
}

function createDocumentInteractionScope({
  record,
  recentEntries
}: {
  record: PersistedWorkspaceRecord
  recentEntries: PersistedRecentEntry[]
}): DocumentInteractionScope {
  const currentEntry = recentEntries.find((entry) =>
    isRecentEntryForWorkspaceRecord(entry, record)
  )
  if (currentEntry) {
    return createDocumentInteractionScopeForRecentEntry(currentEntry)
  }

  return isUntitledDraftRootPath(record.rootPath) ? 'entry' : 'workspace'
}

function createDocumentInteractionScopeForRecentEntry(
  entry: PersistedRecentEntry
): DocumentInteractionScope {
  return entry.kind === 'workspace' ? 'workspace' : 'entry'
}

function createRecentEntryId(entry: PersistedRecentEntry): string {
  return createPersistedRecentEntryId(entry)
}

function createPersistedEditorMode(mode: EditorState['mode']): PersistedEditorMode {
  return mode === 'split' || mode === 'source' ? 'split' : 'document'
}

function normalizePath(path: string): string {
  return path.replace(/\\/gu, '/').replace(/\/+$/u, '') || '/'
}

function isUntitledDraftRootPath(rootPath: string): boolean {
  const normalizedRootPath = normalizePath(rootPath)
  return normalizedRootPath === '/untitled' || normalizedRootPath.startsWith('/drafts/')
}

function basename(path: string): string {
  const normalizedPath = normalizePath(path)
  const segments = normalizedPath.split('/').filter(Boolean)
  return segments.at(-1) ?? normalizedPath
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
