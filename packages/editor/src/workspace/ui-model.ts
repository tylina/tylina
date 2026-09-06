import type { WorkspaceResource, WorkspaceState } from '@tylina/document-intelligence'
import type {
  DocumentFileNavigationPolicy,
  PersistedRecentEntry,
  PersistedWorkspaceRecord
} from '@tylina/editor-host/workspace-persistence'
import { isVirtualWorkspaceRootPath } from '@tylina/editor-host/virtual-workspace-path'
import {
  createWorkspacePathBasename,
  createWorkspacePathChild,
  createWorkspacePathKey,
  createWorkspacePathRelative as createSharedWorkspacePathRelative,
  createWorkspacePathSegments
} from '@tylina/editor-host/workspace-path'
import {
  createDefaultDocumentFileNavigationPolicy,
  isDocumentFileInvisible,
  normalizeDocumentFileNavigationPolicy
} from '../editor/state'
import {
  createDefaultDraftTitle,
  createRecentEntryTitle,
  isPersistedRecentEntryActive
} from './current-entry'

export type WorkspaceSidebarKind = 'untitled' | 'project'

export interface WorkspaceSidebarModel {
  isCollapsed: boolean
  recentEntries: WorkspaceSidebarRecentEntry[]
  workspaces: WorkspaceSidebarWorkspace[]
}

export interface WorkspaceSidebarRecentEntry {
  id: string
  kind: PersistedRecentEntry['kind']
  label: string
  title: string
  pathSummary: string
  contentSummary: string | null
  rootPath: string
  mainFilePath: string | null
  subtitle: string
  isActive: boolean
  updatedAt: number
}

export interface WorkspaceSidebarWorkspace {
  id: string
  kind: WorkspaceSidebarKind
  label: string
  rootPath: string
  isActive: boolean
  isVirtual: boolean
  hasUnsavedChanges: boolean
  sourceFileCount: number
  resourceCount: number
  entryCount: number
  mainFilePath: string | null
  files: WorkspaceSidebarFile[]
  treeItems: WorkspaceSidebarTreeItem[]
}

export interface WorkspaceSidebarFile {
  path: string
  name: string
  relativePath: string
  depth: number
  isMain: boolean
  isActive: boolean
  isDocumentInvisible?: boolean
  isDocumentFocus?: boolean
  canOpenAsSource: boolean
  canOpenAsMain: boolean
  fileKind: WorkspaceSidebarFileKind
  searchContent?: string
}

export type WorkspaceSidebarFileKind = 'typst' | WorkspaceResource['kind']

export type WorkspaceSidebarTreeItem = WorkspaceSidebarTreeFolder | WorkspaceSidebarTreeFile

export interface WorkspaceSidebarTreeFolder {
  kind: 'folder'
  path: string
  name: string
  relativePath: string
  depth: number
  isExpanded: true
}

export interface WorkspaceSidebarTreeFile extends WorkspaceSidebarFile {
  kind: 'file'
}

export function createWorkspaceSidebarModel({
  workspaces,
  browsingWorkspace,
  activeWorkspaceRootPath,
  activeRecentEntryKind,
  activeFilePath,
  recentEntries,
  workspaceFolderPaths,
  isCollapsed = false,
  locale = 'en',
  documentFileNavigationPolicy,
  activeWorkspaceHasUnsavedChanges
}: {
  workspaces: WorkspaceState[]
  browsingWorkspace?: PersistedWorkspaceRecord | null
  activeWorkspaceRootPath?: string
  activeRecentEntryKind?: PersistedRecentEntry['kind']
  activeFilePath?: string
  recentEntries?: PersistedRecentEntry[]
  workspaceFolderPaths?: string[]
  isCollapsed?: boolean
  locale?: string
  documentFileNavigationPolicy?: DocumentFileNavigationPolicy
  activeWorkspaceHasUnsavedChanges?: boolean
}): WorkspaceSidebarModel {
  const activeRootPath =
    activeWorkspaceRootPath ?? browsingWorkspace?.rootPath ?? workspaces[0]?.rootPath
  const materializedWorkspaces = browsingWorkspace
    ? workspaces.filter((workspace) => workspace.rootPath !== browsingWorkspace.rootPath)
    : workspaces
  const sidebarWorkspaces = [
    ...materializedWorkspaces.map((workspace) =>
      createWorkspaceSidebarWorkspace({
        workspace,
        isActive: workspace.rootPath === activeRootPath,
        activeFilePath:
          workspace.rootPath === activeRootPath
            ? activeFilePath ?? workspace.mainFilePath
            : undefined,
        folderPaths: workspace.rootPath === activeRootPath ? workspaceFolderPaths : undefined,
        documentFileNavigationPolicy:
          workspace.rootPath === activeRootPath
            ? documentFileNavigationPolicy
            : undefined,
        hasUnsavedChanges:
          workspace.rootPath === activeRootPath
            ? activeWorkspaceHasUnsavedChanges
            : undefined,
        locale
      })
    ),
    ...(browsingWorkspace
      ? [
          createWorkspaceSidebarWorkspaceFromRecord({
            workspace: browsingWorkspace,
            isActive: browsingWorkspace.rootPath === activeRootPath,
            activeFilePath:
              browsingWorkspace.rootPath === activeRootPath ? activeFilePath : undefined,
            folderPaths:
              browsingWorkspace.rootPath === activeRootPath
                ? workspaceFolderPaths ?? browsingWorkspace.folders
                : browsingWorkspace.folders,
            hasUnsavedChanges:
              browsingWorkspace.rootPath === activeRootPath
                ? activeWorkspaceHasUnsavedChanges
                : undefined,
            locale
          })
        ]
      : [])
  ].map((workspace) => {
    const entry = recentEntries?.find((entry) => entry.kind !== 'file' && entry.rootPath === workspace.rootPath)
    return entry ? { ...workspace, label: createRecentEntryTitle(entry, locale) } : workspace
  })

  return {
    isCollapsed,
    recentEntries: createWorkspaceSidebarRecentEntries({
      recentEntries,
      sourceWorkspaces: workspaces,
      workspaces: sidebarWorkspaces,
      activeRootPath,
      activeRecentEntryKind,
      locale
    }),
    workspaces: sidebarWorkspaces
  }
}

type WorkspaceSidebarFileSource = Pick<
  PersistedWorkspaceRecord,
  'rootPath' | 'mainFilePath' | 'folders' | 'filePaths' | 'files' | 'resources'
>

function createWorkspaceSidebarWorkspaceFromRecord({
  workspace,
  isActive,
  activeFilePath,
  folderPaths,
  hasUnsavedChanges,
  locale
}: {
  workspace: PersistedWorkspaceRecord
  isActive: boolean
  activeFilePath?: string | null
  folderPaths?: string[]
  hasUnsavedChanges?: boolean
  locale: string
}): WorkspaceSidebarWorkspace {
  const kind: WorkspaceSidebarKind = isVirtualWorkspaceRootPath(workspace.rootPath)
    ? 'untitled'
    : 'project'
  const files = listWorkspaceTextFilePaths(workspace)
  const resourceCount = Object.keys(workspace.resources).length
  const activePath =
    activeFilePath && workspace.files[activeFilePath]
      ? activeFilePath
      : workspace.activeSourceFilePath && workspace.files[workspace.activeSourceFilePath]
        ? workspace.activeSourceFilePath
        : workspace.mainFilePath ?? undefined
  const documentFileNavigationPolicy = normalizeDocumentFileNavigationPolicy({
    policy: workspace.documentFileNavigationPolicy,
    filePaths: files
  })

  return {
    id: workspace.rootPath,
    kind,
    label: kind === 'untitled'
      ? createDefaultDraftTitle(locale)
      : createWorkspacePathBasename(workspace.rootPath),
    rootPath: workspace.rootPath,
    isActive,
    isVirtual: kind === 'untitled',
    hasUnsavedChanges: hasUnsavedChanges ?? (kind === 'untitled'),
    sourceFileCount: files.filter((path) => path.endsWith('.typ')).length,
    resourceCount,
    entryCount: files.length + resourceCount,
    mainFilePath: workspace.mainFilePath,
    files: files.map((path) => createWorkspaceSidebarFile({
      workspace,
      path,
      activePath,
      documentFileNavigationPolicy
    })),
    treeItems: createWorkspaceSidebarTreeItems({
      workspace: { ...workspace, folders: folderPaths ?? workspace.folders },
      activePath,
      documentFileNavigationPolicy
    })
  }
}

function createWorkspaceSidebarWorkspace({
  workspace,
  isActive,
  activeFilePath,
  folderPaths,
  documentFileNavigationPolicy = createDefaultDocumentFileNavigationPolicy(),
  hasUnsavedChanges,
  locale
}: {
  workspace: WorkspaceState
  isActive: boolean
  activeFilePath?: string
  folderPaths?: string[]
  documentFileNavigationPolicy?: DocumentFileNavigationPolicy
  hasUnsavedChanges?: boolean
  locale: string
}): WorkspaceSidebarWorkspace {
  const activePath = activeFilePath ?? workspace.mainFilePath
  const kind: WorkspaceSidebarKind = isVirtualWorkspaceRootPath(workspace.rootPath)
    ? 'untitled'
    : 'project'
  const files = listWorkspaceTextFilePaths(workspace)
  const resourceCount = Object.keys(workspace.resources).length

  return {
    id: workspace.rootPath,
    kind,
    label: kind === 'untitled'
      ? createDefaultDraftTitle(locale)
      : createWorkspacePathBasename(workspace.rootPath),
    rootPath: workspace.rootPath,
    isActive,
    isVirtual: kind === 'untitled',
    hasUnsavedChanges:
      hasUnsavedChanges ?? (kind === 'untitled' || workspace.sourceRevision > 0),
    sourceFileCount: files.filter((path) => path.endsWith('.typ')).length,
    resourceCount,
    entryCount: files.length + resourceCount,
    mainFilePath: workspace.mainFilePath,
    files: files.map((path) => createWorkspaceSidebarFile({
      workspace,
      path,
      activePath,
      documentFileNavigationPolicy
    })),
    treeItems: createWorkspaceSidebarTreeItems({
      workspace: { ...workspace, folders: folderPaths },
      activePath,
      documentFileNavigationPolicy
    })
  }
}

export function setWorkspaceMainFile(
  workspace: WorkspaceState,
  filePath: string
): WorkspaceState {
  if (!workspace.files[filePath]) {
    throw new Error(`Cannot set missing workspace main file: ${filePath}`)
  }

  if (!filePath.endsWith('.typ')) {
    throw new Error(`Workspace main file must be a Typst file: ${filePath}`)
  }

  if (workspace.mainFilePath === filePath) {
    return workspace
  }

  return {
    ...workspace,
    mainFilePath: filePath
  }
}

function createWorkspaceSidebarFile({
  workspace,
  path,
  activePath,
  documentFileNavigationPolicy
}: {
  workspace: WorkspaceSidebarFileSource
  path: string
  activePath?: string
  documentFileNavigationPolicy: DocumentFileNavigationPolicy
}): WorkspaceSidebarFile {
  const relativePath = createWorkspaceRelativePath(workspace.rootPath, path)
  const isTextFile = Boolean(workspace.files[path]) || !workspace.resources[path]

  return {
    path,
    name: createWorkspacePathBasename(path),
    relativePath,
    depth: pathDepth(relativePath),
    isMain: Boolean(workspace.mainFilePath) && path === workspace.mainFilePath,
    isActive: path === activePath,
    isDocumentInvisible: isDocumentFileInvisible(documentFileNavigationPolicy, path),
    isDocumentFocus: documentFileNavigationPolicy.focusFilePath === path,
    canOpenAsSource: isTextFile,
    canOpenAsMain: isTextFile && path.endsWith('.typ'),
    fileKind: createWorkspaceSidebarFileKind({ workspace, path }),
    searchContent: workspace.files[path]?.contents
  }
}

function createWorkspaceSidebarTreeItems({
  workspace,
  activePath,
  documentFileNavigationPolicy
}: {
  workspace: WorkspaceSidebarFileSource
  activePath?: string
  documentFileNavigationPolicy: DocumentFileNavigationPolicy
}): WorkspaceSidebarTreeItem[] {
  const items: WorkspaceSidebarTreeItem[] = []
  const emittedFolders = new Set<string>()

  for (const entry of createWorkspaceSidebarTreeEntries(workspace)) {
    const { relativePath, segments } = entry
    let folderRelativePath = ''

    for (const segment of entry.kind === 'folder' ? segments : segments.slice(0, -1)) {
      folderRelativePath = folderRelativePath ? `${folderRelativePath}/${segment}` : segment
      if (emittedFolders.has(folderRelativePath)) {
        continue
      }

      emittedFolders.add(folderRelativePath)
      items.push(createWorkspaceSidebarTreeFolder({ workspace, relativePath: folderRelativePath }))
    }

    if (entry.kind === 'folder') {
      continue
    }

    items.push({
      ...createWorkspaceSidebarFile({
        workspace,
        path: entry.path,
        activePath,
        documentFileNavigationPolicy
      }),
      kind: 'file'
    })
  }

  return items
}

function createWorkspaceSidebarTreeEntries(
  workspace: WorkspaceSidebarFileSource
): WorkspaceSidebarTreeEntry[] {
  const entries = new Map<string, { path: string; kind: 'file' | 'folder' }>()
  for (const path of listWorkspaceTextFilePaths(workspace)) {
    entries.set(path, { path, kind: 'file' })
  }
  for (const resource of Object.values(workspace.resources)) {
    entries.set(resource.path, { path: resource.path, kind: 'file' })
  }
  for (const path of workspace.folders ?? []) {
    if (!entries.has(path)) {
      entries.set(path, { path, kind: 'folder' })
    }
  }

  return Array.from(entries.values())
    .map((entry): WorkspaceSidebarTreeEntry => {
      const relativePath = createWorkspaceRelativePath(workspace.rootPath, entry.path)
      const segments = createWorkspacePathSegments(relativePath)
      return {
        ...entry,
        relativePath,
        segments,
        sortSegments: entry.kind === 'folder' ? [...segments, '\0'] : segments
      }
    })
    .sort((left, right) =>
      compareWorkspaceTreeEntrySegments(left.sortSegments, right.sortSegments)
    )
}

function createWorkspaceSidebarFileKind({
  workspace,
  path
}: {
  workspace: WorkspaceSidebarFileSource
  path: string
}): WorkspaceSidebarFileKind {
  const isTextFile = Boolean(workspace.files[path]) || !workspace.resources[path]
  if (isTextFile && path.endsWith('.typ')) {
    return 'typst'
  }

  if (isTextFile) {
    const extension = path.slice(path.lastIndexOf('.')).toLowerCase()
    if (extension === '.svg') return 'image'
    if (extension === '.bib') return 'bibliography'
    if (['.csv', '.json', '.toml', '.yaml', '.yml'].includes(extension)) return 'data'
  }

  return workspace.resources[path]?.kind ?? 'other'
}

function listWorkspaceTextFilePaths(workspace: WorkspaceSidebarFileSource): string[] {
  return sortWorkspacePaths(workspace.filePaths ?? Object.keys(workspace.files))
}

function createWorkspaceSidebarTreeFolder({
  workspace,
  relativePath
}: {
  workspace: WorkspaceSidebarFileSource
  relativePath: string
}): WorkspaceSidebarTreeFolder {
  return {
    kind: 'folder',
    path: createWorkspaceAbsolutePath(workspace.rootPath, relativePath),
    name: createWorkspacePathBasename(relativePath),
    relativePath,
    depth: pathDepth(relativePath),
    isExpanded: true
  }
}

function createWorkspaceSidebarRecentEntries({
  recentEntries,
  sourceWorkspaces,
  workspaces,
  activeRootPath,
  activeRecentEntryKind,
  locale
}: {
  recentEntries: PersistedRecentEntry[] | undefined
  sourceWorkspaces: WorkspaceState[]
  workspaces: WorkspaceSidebarWorkspace[]
  activeRootPath: string | undefined
  activeRecentEntryKind: PersistedRecentEntry['kind'] | undefined
  locale: string
}): WorkspaceSidebarRecentEntry[] {
  const usesPersistedRecentEntries = recentEntries !== undefined
  const sourceEntries: PersistedRecentEntry[] = usesPersistedRecentEntries
    ? recentEntries ?? []
    : workspaces.map((workspace) => ({
        kind: workspace.kind === 'untitled' ? ('untitled' as const) : ('workspace' as const),
        rootPath: workspace.rootPath,
        mainFilePath: workspace.mainFilePath,
        label: workspace.label,
        updatedAt: 0
      }))

  const activeWorkspace = workspaces.find((workspace) => workspace.isActive)
  const activeMainFilePath = activeWorkspace?.mainFilePath
  const resolvedActiveRecentEntryKind =
    activeRecentEntryKind ??
    (
      usesPersistedRecentEntries
        ? undefined
        : activeWorkspace?.kind === 'untitled'
          ? 'untitled'
          : 'workspace'
    )
  const entries = sourceEntries.map((entry) =>
    createWorkspaceSidebarRecentEntry({
      entry,
      workspace: usesPersistedRecentEntries
        ? undefined
        : workspaces.find((workspace) => workspace.rootPath === entry.rootPath),
        workspaceFileContents: createRecentEntryWorkspaceFileContents({
          entry,
          workspaces: sourceWorkspaces
        }),
        isActive: resolvedActiveRecentEntryKind !== undefined &&
          isPersistedRecentEntryActive(entry, {
            kind: resolvedActiveRecentEntryKind,
            rootPath: activeRootPath,
            mainFilePath: activeMainFilePath
          }),
      locale
    })
  )

  return usesPersistedRecentEntries
    ? entries.sort(
        (left, right) =>
          right.updatedAt - left.updatedAt || left.label.localeCompare(right.label, 'en')
      )
    : entries
}

function createWorkspaceSidebarRecentEntry({
  entry,
  workspace,
  workspaceFileContents,
  isActive,
  locale
}: {
  entry: PersistedRecentEntry
  workspace?: WorkspaceSidebarWorkspace
  workspaceFileContents?: string
  isActive: boolean
  locale: string
}): WorkspaceSidebarRecentEntry {
  const title = createRecentEntryTitle(entry, locale)
  return {
    id: createWorkspaceSidebarRecentEntryId(entry),
    kind: entry.kind,
    label: entry.label,
    title,
    pathSummary: entry.rootPath,
    contentSummary: entry.contentSummary ?? createTypstSourceSummary(workspaceFileContents),
    rootPath: entry.rootPath,
    mainFilePath: entry.mainFilePath,
    subtitle: workspace
      ? `${workspace.entryCount} item${workspace.entryCount === 1 ? '' : 's'}`
      : entry.mainFilePath
        ? createWorkspacePathBasename(entry.mainFilePath)
        : 'No main file',
    isActive,
    updatedAt: entry.updatedAt
  }
}

function createWorkspaceSidebarRecentEntryId(entry: PersistedRecentEntry): string {
  return entry.kind === 'workspace'
    ? `${entry.kind}:${entry.rootPath}`
    : `${entry.kind}:${entry.rootPath}:${entry.mainFilePath}`
}

function createRecentEntryWorkspaceFileContents({
  entry,
  workspaces
}: {
  entry: PersistedRecentEntry
  workspaces: WorkspaceState[]
}): string | undefined {
  if (!entry.mainFilePath) {
    return undefined
  }

  const mainFilePath = entry.mainFilePath
  return workspaces.find((workspace) => workspace.files[mainFilePath])?.files[mainFilePath]
    ?.contents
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

function createWorkspaceRelativePath(rootPath: string, path: string): string {
  return createSharedWorkspacePathRelative({ rootPath, path })
    ?? createWorkspacePathBasename(path)
}

function createWorkspaceAbsolutePath(rootPath: string, relativePath: string): string {
  return createWorkspacePathChild({ rootPath, relativePath })
}

interface WorkspaceSidebarTreeEntry {
  path: string
  kind: 'file' | 'folder'
  relativePath: string
  segments: string[]
  sortSegments: string[]
}

function compareWorkspaceTreeEntrySegments(
  leftSegments: string[],
  rightSegments: string[]
): number {
  const segmentCount = Math.max(leftSegments.length, rightSegments.length)

  for (let index = 0; index < segmentCount; index += 1) {
    const leftSegment = leftSegments[index]
    const rightSegment = rightSegments[index]
    if (leftSegment === undefined) {
      return -1
    }
    if (rightSegment === undefined) {
      return 1
    }
    if (leftSegment === rightSegment) {
      continue
    }

    const leftIsFolderAtLevel = index < leftSegments.length - 1
    const rightIsFolderAtLevel = index < rightSegments.length - 1
    if (leftIsFolderAtLevel !== rightIsFolderAtLevel) {
      return leftIsFolderAtLevel ? -1 : 1
    }

    return leftSegment.localeCompare(rightSegment, 'en')
  }

  return 0
}

function sortWorkspacePaths(paths: readonly string[]): string[] {
  return paths
    .map((path) => ({ path, key: createWorkspacePathKey(path) }))
    .sort((left, right) => left.key.localeCompare(right.key, 'en'))
    .map(({ path }) => path)
}

function pathDepth(relativePath: string): number {
  return Math.max(0, createWorkspacePathSegments(relativePath).length - 1)
}
