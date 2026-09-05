import { createWorkspaceState, type WorkspaceState } from '@tylina/document-intelligence'

import type {
  PersistedEditorMode,
  PersistedRecentEntry,
  PersistedWorkspaceOpenResult,
  PersistedWorkspaceRecord,
  PersistedWorkspaceSession,
  WorkspaceSessionSaveRequest
} from '@tylina/editor-host/workspace-persistence'
import { WORKSPACE_RECENT_ENTRY_LIMIT } from '@tylina/editor-host/workspace-persistence'
import { isVirtualWorkspaceRootPath } from '@tylina/editor-host/virtual-workspace-path'
import {
  createWorkspacePathBasename,
  isWorkspacePathAtOrInside
} from '@tylina/editor-host/workspace-path'
import {
  createInitialEditorState,
  createInitialEditorStateFromWorkspace,
  createInitialLoadingEditorState,
  createInitialLoadingEditorStateFromWorkspace,
  normalizeDocumentFileNavigationPolicy,
  type DocumentInteractionScope,
  type EditorState
} from '../editor/state'
import { resolveActiveRecentEntryKind } from './current-entry'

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
  const currentRecentEntryKind = resolveActiveRecentEntryKind({
    rootPath: state.workspace.rootPath,
    documentInteractionScope: state.documentInteractionScope,
    isBrowsingWorkspace: false
  })
  const currentRecentEntry = createCurrentRecentEntry({
    record: workspaceRecord,
    recentEntries,
    kind: currentRecentEntryKind,
    updatedAt: now
  })

  return {
    version: 1,
    updatedAt: now,
    sidebarCollapsed,
    currentWorkspaceRootPath: state.workspace.rootPath,
    currentRecentEntryKind,
    activeSourceFilePath: state.activeSourceFilePath,
    mode: createPersistedEditorMode(state.mode),
    workspaces: [workspaceRecord],
    recentEntries: mergePersistedRecentEntries([currentRecentEntry, ...recentEntries])
  }
}

export function createWorkspaceSessionSaveRequest(
  session: PersistedWorkspaceSession,
  draftBaseline: PersistedWorkspaceRecord | null = null,
  {
    includeDraftContents = true
  }: {
    includeDraftContents?: boolean
  } = {}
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
      isRecentEntryForWorkspaceRecord(
        candidate,
        currentWorkspace,
        session.currentRecentEntryKind
      )
    ) ?? createRecentEntryFromWorkspaceRecord(
      currentWorkspace,
      session.updatedAt,
      session.currentRecentEntryKind
    )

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
    ...(includeDraftContents && isVirtualWorkspaceRootPath(currentWorkspace.rootPath)
      ? {
          draftWorkspace: currentWorkspace,
          ...(draftBaseline?.rootPath === currentWorkspace.rootPath
            ? { draftBaseline }
            : {})
        }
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
    kind: 'workspace',
    updatedAt: now
  })

  return {
    version: 1,
    updatedAt: now,
    sidebarCollapsed,
    currentWorkspaceRootPath: record.rootPath,
    currentRecentEntryKind: 'workspace',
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
  const currentIndex = current.filePaths ? new Set(current.filePaths) : null
  const locallyRemoved = new Set(currentIndex ? Object.keys(previousDisk.files).filter((path) =>
    !current.files[path] && !current.resources[path] && !currentIndex.has(path)
  ) : [])
  for (const [path, diskFile] of Object.entries(nextDisk.files)) {
    if (locallyRemoved.has(path)) continue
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
  const filePaths = [...new Set([
    ...[...nextWorkspaceFilePaths].filter((path) => !locallyRemoved.has(path)), ...Object.keys(files)
  ])]

  return {
    rootPath: current.rootPath,
    mainFilePath,
    ...(nextDisk.rootAccess ? { rootAccess: nextDisk.rootAccess } : {}),
    ...(nextDisk.diskRevision ? { diskRevision: nextDisk.diskRevision } : {}),
    activeSourceFilePath,
    ...(nextDisk.filePaths ? { filePaths } : {}),
    ...createPersistedDocumentFileNavigationPolicy({
      policy: current.documentFileNavigationPolicy,
      filePaths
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
  return isWorkspacePathAtOrInside(path, parentPath)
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
    recentEntries: session.recentEntries,
    currentRecentEntryKind: session.currentRecentEntryKind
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
    currentRecentEntryKind: result.recentEntry.kind,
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
      policy: documentFileNavigationPolicy
    }),
    ...(workspace.filePaths ? { filePaths: workspace.filePaths } : {}),
    ...(folders ? { folders } : {}),
    files: workspace.files,
    resources: workspace.resources
  }
}

function createPersistedDocumentFileNavigationPolicy({
  policy,
  filePaths
}: {
  policy: EditorState['documentFileNavigationPolicy'] | null | undefined
  filePaths?: Iterable<string>
}): Pick<PersistedWorkspaceRecord, 'documentFileNavigationPolicy'> | object {
  const persistedPolicy = filePaths
    ? normalizeDocumentFileNavigationPolicy({ policy, filePaths })
    : policy
  return persistedPolicy?.focusFilePath ||
    Object.keys(persistedPolicy?.visibilityOverrides ?? {}).length > 0
    ? { documentFileNavigationPolicy: persistedPolicy }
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
  updatedAt: number,
  requestedKind?: PersistedRecentEntry['kind']
): PersistedRecentEntry {
  const isUntitled = isVirtualWorkspaceRootPath(record.rootPath)
  const kind =
    requestedKind === 'file' && record.mainFilePath
      ? 'file'
      : isUntitled
        ? 'untitled'
        : 'workspace'
  const entryPath = kind === 'file' ? record.mainFilePath! : record.rootPath

  return {
    kind,
    rootPath: entryPath,
    mainFilePath: record.mainFilePath,
    ...(record.documentFileNavigationPolicy
      ? { documentFileNavigationPolicy: record.documentFileNavigationPolicy }
      : {}),
    label: kind === 'untitled' ? 'Untitled' : createWorkspacePathBasename(entryPath),
    contentSummary: createTypstSourceSummary(
      record.mainFilePath ? record.files[record.mainFilePath]?.contents : undefined
    ),
    updatedAt
  }
}

function createCurrentRecentEntry({
  record,
  recentEntries,
  kind,
  updatedAt
}: {
  record: PersistedWorkspaceRecord
  recentEntries: PersistedRecentEntry[]
  kind: PersistedRecentEntry['kind']
  updatedAt: number
}): PersistedRecentEntry {
  const existingEntry = recentEntries.find((entry) =>
    isRecentEntryForWorkspaceRecord(entry, record, kind)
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
  return createRecentEntryFromWorkspaceRecord(record, updatedAt, kind)
}

function isRecentEntryForWorkspaceRecord(
  entry: PersistedRecentEntry,
  record: PersistedWorkspaceRecord,
  kind?: PersistedRecentEntry['kind']
): boolean {
  if (kind && entry.kind !== kind) {
    return false
  }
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
  recentEntries,
  currentRecentEntryKind
}: {
  record: PersistedWorkspaceRecord
  recentEntries: PersistedRecentEntry[]
  currentRecentEntryKind?: PersistedRecentEntry['kind']
}): DocumentInteractionScope {
  if (currentRecentEntryKind) {
    return currentRecentEntryKind === 'workspace' ? 'workspace' : 'entry'
  }
  const currentEntry = recentEntries.find((entry) =>
    isRecentEntryForWorkspaceRecord(entry, record)
  )
  if (currentEntry) {
    return createDocumentInteractionScopeForRecentEntry(currentEntry)
  }

  return isVirtualWorkspaceRootPath(record.rootPath) ? 'entry' : 'workspace'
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
