import type { WorkspaceResource, WorkspaceState } from '@tylina/document-intelligence'
import type {
  PersistedRecentEntry,
  PersistedWorkspaceRecord
} from '../../../shared/workspace-persistence'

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
  resources: WorkspaceSidebarResource[]
}

export interface WorkspaceSidebarFile {
  path: string
  name: string
  relativePath: string
  depth: number
  isMain: boolean
  isActive: boolean
  canOpenAsSource: boolean
  canOpenAsMain: boolean
  fileKind: WorkspaceSidebarFileKind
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

export interface WorkspaceSidebarResource {
  path: string
  name: string
  relativePath: string
  kind: WorkspaceResource['kind']
}

export function createWorkspaceSidebarModel({
  workspaces,
  browsingWorkspace,
  activeWorkspaceRootPath,
  activeFilePath,
  recentEntries,
  isCollapsed = false,
  locale = 'en'
}: {
  workspaces: WorkspaceState[]
  browsingWorkspace?: PersistedWorkspaceRecord | null
  activeWorkspaceRootPath?: string
  activeFilePath?: string
  recentEntries?: PersistedRecentEntry[]
  isCollapsed?: boolean
  locale?: string
}): WorkspaceSidebarModel {
  const activeRootPath =
    activeWorkspaceRootPath ?? browsingWorkspace?.rootPath ?? workspaces[0]?.rootPath
  const sidebarWorkspaces = [
    ...workspaces.map((workspace) =>
      createWorkspaceSidebarWorkspace({
        workspace,
        isActive: workspace.rootPath === activeRootPath,
        activeFilePath:
          workspace.rootPath === activeRootPath
            ? activeFilePath ?? workspace.mainFilePath
            : undefined,
        locale
      })
    ),
    ...(browsingWorkspace &&
    !workspaces.some((workspace) => workspace.rootPath === browsingWorkspace.rootPath)
      ? [
          createWorkspaceSidebarWorkspaceFromRecord({
            workspace: browsingWorkspace,
            isActive: browsingWorkspace.rootPath === activeRootPath,
            activeFilePath:
              browsingWorkspace.rootPath === activeRootPath ? activeFilePath : undefined,
            locale
          })
        ]
      : [])
  ]

  return {
    isCollapsed,
    recentEntries: createWorkspaceSidebarRecentEntries({
      recentEntries,
      sourceWorkspaces: workspaces,
      workspaces: sidebarWorkspaces,
      activeRootPath,
      locale
    }),
    workspaces: sidebarWorkspaces
  }
}

type WorkspaceSidebarFileSource = Pick<
  PersistedWorkspaceRecord,
  'rootPath' | 'mainFilePath' | 'files' | 'resources'
>

function createWorkspaceSidebarWorkspaceFromRecord({
  workspace,
  isActive,
  activeFilePath,
  locale
}: {
  workspace: PersistedWorkspaceRecord
  isActive: boolean
  activeFilePath?: string | null
  locale: string
}): WorkspaceSidebarWorkspace {
  const normalizedRoot = normalizePath(workspace.rootPath)
  const kind: WorkspaceSidebarKind = isUntitledDraftRootPath(normalizedRoot)
    ? 'untitled'
    : 'project'
  const files = Object.keys(workspace.files).sort(compareWorkspacePaths)
  const resources = Object.values(workspace.resources).sort((a, b) =>
    compareWorkspacePaths(a.path, b.path)
  )
  const activePath =
    activeFilePath && workspace.files[activeFilePath]
      ? activeFilePath
      : workspace.activeSourceFilePath && workspace.files[workspace.activeSourceFilePath]
        ? workspace.activeSourceFilePath
        : workspace.mainFilePath ?? undefined

  return {
    id: workspace.rootPath,
    kind,
    label: kind === 'untitled' ? createDefaultDraftTitle(locale) : basename(normalizedRoot),
    rootPath: workspace.rootPath,
    isActive,
    isVirtual: kind === 'untitled',
    hasUnsavedChanges: kind === 'untitled',
    sourceFileCount: files.filter((path) => path.endsWith('.typ')).length,
    resourceCount: resources.length,
    entryCount: files.length + resources.length,
    mainFilePath: workspace.mainFilePath,
    files: files.map((path) => createWorkspaceSidebarFile({ workspace, path, activePath })),
    treeItems: createWorkspaceSidebarTreeItems({ workspace, activePath }),
    resources: resources.map((resource) => createWorkspaceSidebarResource({ workspace, resource }))
  }
}

function createWorkspaceSidebarWorkspace({
  workspace,
  isActive,
  activeFilePath,
  locale
}: {
  workspace: WorkspaceState
  isActive: boolean
  activeFilePath?: string
  locale: string
}): WorkspaceSidebarWorkspace {
  const normalizedRoot = normalizePath(workspace.rootPath)
  const activePath = activeFilePath ?? workspace.mainFilePath
  const kind: WorkspaceSidebarKind = isUntitledDraftRootPath(normalizedRoot)
    ? 'untitled'
    : 'project'
  const files = Object.keys(workspace.files).sort(compareWorkspacePaths)
  const resources = Object.values(workspace.resources).sort((a, b) =>
    compareWorkspacePaths(a.path, b.path)
  )

  return {
    id: workspace.rootPath,
    kind,
    label: kind === 'untitled' ? createDefaultDraftTitle(locale) : basename(normalizedRoot),
    rootPath: workspace.rootPath,
    isActive,
    isVirtual: kind === 'untitled',
    hasUnsavedChanges: kind === 'untitled' || workspace.sourceRevision > 0,
    sourceFileCount: files.filter((path) => path.endsWith('.typ')).length,
    resourceCount: resources.length,
    entryCount: files.length + resources.length,
    mainFilePath: workspace.mainFilePath,
    files: files.map((path) => createWorkspaceSidebarFile({ workspace, path, activePath })),
    treeItems: createWorkspaceSidebarTreeItems({ workspace, activePath }),
    resources: resources.map((resource) => createWorkspaceSidebarResource({ workspace, resource }))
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
  activePath
}: {
  workspace: WorkspaceSidebarFileSource
  path: string
  activePath?: string
}): WorkspaceSidebarFile {
  const relativePath = createWorkspaceRelativePath(workspace.rootPath, path)

  return {
    path,
    name: basename(path),
    relativePath,
    depth: pathDepth(relativePath),
    isMain: Boolean(workspace.mainFilePath) && path === workspace.mainFilePath,
    isActive: path === activePath,
    canOpenAsSource: Boolean(workspace.files[path]),
    canOpenAsMain: Boolean(workspace.files[path]) && path.endsWith('.typ'),
    fileKind: createWorkspaceSidebarFileKind({ workspace, path })
  }
}

function createWorkspaceSidebarTreeItems({
  workspace,
  activePath
}: {
  workspace: WorkspaceSidebarFileSource
  activePath?: string
}): WorkspaceSidebarTreeItem[] {
  const items: WorkspaceSidebarTreeItem[] = []
  const emittedFolders = new Set<string>()

  for (const entry of createWorkspaceSidebarTreeFileEntries(workspace)) {
    const relativePath = createWorkspaceRelativePath(workspace.rootPath, entry.path)
    const segments = relativePath.split('/').filter(Boolean)
    let folderRelativePath = ''

    for (const segment of segments.slice(0, -1)) {
      folderRelativePath = folderRelativePath ? `${folderRelativePath}/${segment}` : segment
      if (emittedFolders.has(folderRelativePath)) {
        continue
      }

      emittedFolders.add(folderRelativePath)
      items.push(createWorkspaceSidebarTreeFolder({ workspace, relativePath: folderRelativePath }))
    }

    items.push({
      ...createWorkspaceSidebarFile({ workspace, path: entry.path, activePath }),
      kind: 'file'
    })
  }

  return items
}

function createWorkspaceSidebarTreeFileEntries(
  workspace: WorkspaceSidebarFileSource
): Array<{ path: string }> {
  const entries = new Map<string, { path: string }>()
  for (const path of Object.keys(workspace.files)) {
    entries.set(path, { path })
  }
  for (const resource of Object.values(workspace.resources)) {
    entries.set(resource.path, { path: resource.path })
  }

  return Array.from(entries.values()).sort((left, right) =>
    compareWorkspaceTreeEntryPaths(
      createWorkspaceRelativePath(workspace.rootPath, left.path),
      createWorkspaceRelativePath(workspace.rootPath, right.path)
    )
  )
}

function createWorkspaceSidebarFileKind({
  workspace,
  path
}: {
  workspace: WorkspaceSidebarFileSource
  path: string
}): WorkspaceSidebarFileKind {
  if (workspace.files[path]?.path === path && path.endsWith('.typ')) {
    return 'typst'
  }

  return workspace.resources[path]?.kind ?? 'other'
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
    name: basename(relativePath),
    relativePath,
    depth: pathDepth(relativePath),
    isExpanded: true
  }
}

function createWorkspaceSidebarResource({
  workspace,
  resource
}: {
  workspace: WorkspaceSidebarFileSource
  resource: WorkspaceResource
}): WorkspaceSidebarResource {
  const relativePath = createWorkspaceRelativePath(workspace.rootPath, resource.path)

  return {
    path: resource.path,
    name: basename(resource.path),
    relativePath,
    kind: resource.kind
  }
}

function createWorkspaceSidebarRecentEntries({
  recentEntries,
  sourceWorkspaces,
  workspaces,
  activeRootPath,
  locale
}: {
  recentEntries: PersistedRecentEntry[] | undefined
  sourceWorkspaces: WorkspaceState[]
  workspaces: WorkspaceSidebarWorkspace[]
  activeRootPath: string | undefined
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

  const activeMainFilePath = workspaces.find((workspace) => workspace.isActive)?.mainFilePath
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
        isActive: isRecentEntryActive(entry, {
          activeRootPath,
          activeMainFilePath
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

function isRecentEntryActive(
  entry: PersistedRecentEntry,
  {
    activeRootPath,
    activeMainFilePath
  }: {
    activeRootPath: string | undefined
    activeMainFilePath: string | null | undefined
  }
): boolean {
  if (entry.kind === 'workspace') {
    return entry.rootPath === activeRootPath
  }

  if (!activeMainFilePath || entry.mainFilePath !== activeMainFilePath) {
    return false
  }

  return entry.rootPath === activeMainFilePath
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
  const isDocumentEntry = entry.kind === 'file' || entry.kind === 'untitled'
  const title = createRecentEntryTitle(entry, locale)
  return {
    id: createWorkspaceSidebarRecentEntryId(entry),
    kind: entry.kind,
    label: entry.label,
    title,
    pathSummary: entry.rootPath,
    contentSummary: isDocumentEntry
      ? entry.contentSummary ?? createTypstSourceSummary(workspaceFileContents)
      : null,
    rootPath: entry.rootPath,
    mainFilePath: entry.mainFilePath,
    subtitle: workspace
      ? `${workspace.entryCount} item${workspace.entryCount === 1 ? '' : 's'}`
      : entry.mainFilePath
        ? basename(entry.mainFilePath)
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

function createRecentEntryTitle(entry: PersistedRecentEntry, locale: string): string {
  if (entry.kind !== 'untitled') {
    return entry.label
  }

  return entry.label === 'Untitled' ? createDefaultDraftTitle(locale) : entry.label
}

function createDefaultDraftTitle(locale: string): string {
  return locale.toLowerCase().startsWith('zh') ? '未命名' : 'Untitled'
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
  const normalizedRoot = normalizePath(rootPath).replace(/\/+$/u, '')
  const normalizedPath = normalizePath(path)
  const prefix = `${normalizedRoot}/`

  return normalizedPath.startsWith(prefix) ? normalizedPath.slice(prefix.length) : normalizedPath
}

function createWorkspaceAbsolutePath(rootPath: string, relativePath: string): string {
  const normalizedRoot = normalizePath(rootPath).replace(/\/+$/u, '')
  return `${normalizedRoot}/${relativePath}`
}

function compareWorkspacePaths(left: string, right: string): number {
  return normalizePath(left).localeCompare(normalizePath(right), 'en')
}

function compareWorkspaceTreeEntryPaths(left: string, right: string): number {
  const leftSegments = normalizePath(left).split('/').filter(Boolean)
  const rightSegments = normalizePath(right).split('/').filter(Boolean)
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

function normalizePath(path: string): string {
  return path.replace(/\\/g, '/')
}

function isUntitledDraftRootPath(rootPath: string): boolean {
  const normalizedRootPath = normalizePath(rootPath).replace(/\/+$/u, '')
  return normalizedRootPath === '/untitled' || normalizedRootPath.startsWith('/drafts/')
}

function basename(path: string): string {
  const normalized = normalizePath(path).replace(/\/+$/u, '')
  return normalized.slice(normalized.lastIndexOf('/') + 1)
}

function pathDepth(relativePath: string): number {
  return relativePath.split('/').length - 1
}
