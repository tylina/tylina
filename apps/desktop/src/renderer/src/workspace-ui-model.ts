import type { WorkspaceResource, WorkspaceState } from '@tylina/document-intelligence'

export type WorkspaceSidebarKind = 'untitled' | 'project'

export interface WorkspaceSidebarModel {
  isCollapsed: boolean
  workspaces: WorkspaceSidebarWorkspace[]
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
  mainFilePath: string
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
  canOpenAsMain: boolean
}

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
  activeWorkspaceRootPath,
  activeFilePath,
  isCollapsed = false
}: {
  workspaces: WorkspaceState[]
  activeWorkspaceRootPath?: string
  activeFilePath?: string
  isCollapsed?: boolean
}): WorkspaceSidebarModel {
  const activeRootPath = activeWorkspaceRootPath ?? workspaces[0]?.rootPath

  return {
    isCollapsed,
    workspaces: workspaces.map((workspace) =>
      createWorkspaceSidebarWorkspace({
        workspace,
        isActive: workspace.rootPath === activeRootPath,
        activeFilePath:
          workspace.rootPath === activeRootPath ? activeFilePath ?? workspace.mainFilePath : undefined
      })
    )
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

function createWorkspaceSidebarWorkspace({
  workspace,
  isActive,
  activeFilePath
}: {
  workspace: WorkspaceState
  isActive: boolean
  activeFilePath?: string
}): WorkspaceSidebarWorkspace {
  const normalizedRoot = normalizePath(workspace.rootPath)
  const activePath = activeFilePath ?? workspace.mainFilePath
  const kind: WorkspaceSidebarKind = normalizedRoot === '/untitled' ? 'untitled' : 'project'
  const files = Object.keys(workspace.files).sort(compareWorkspacePaths)
  const resources = Object.values(workspace.resources).sort((a, b) =>
    compareWorkspacePaths(a.path, b.path)
  )

  return {
    id: workspace.rootPath,
    kind,
    label: kind === 'untitled' ? 'Untitled' : basename(normalizedRoot),
    rootPath: workspace.rootPath,
    isActive,
    isVirtual: kind === 'untitled',
    hasUnsavedChanges: kind === 'untitled' || workspace.sourceRevision > 0,
    sourceFileCount: files.filter((path) => path.endsWith('.typ')).length,
    resourceCount: resources.length,
    mainFilePath: workspace.mainFilePath,
    files: files.map((path) => createWorkspaceSidebarFile({ workspace, path, activePath })),
    treeItems: createWorkspaceSidebarTreeItems({ workspace, activePath }),
    resources: resources.map((resource) => createWorkspaceSidebarResource({ workspace, resource }))
  }
}

function createWorkspaceSidebarFile({
  workspace,
  path,
  activePath
}: {
  workspace: WorkspaceState
  path: string
  activePath: string
}): WorkspaceSidebarFile {
  const relativePath = createWorkspaceRelativePath(workspace.rootPath, path)

  return {
    path,
    name: basename(path),
    relativePath,
    depth: pathDepth(relativePath),
    isMain: path === workspace.mainFilePath,
    isActive: path === activePath,
    canOpenAsMain: path.endsWith('.typ')
  }
}

function createWorkspaceSidebarTreeItems({
  workspace,
  activePath
}: {
  workspace: WorkspaceState
  activePath: string
}): WorkspaceSidebarTreeItem[] {
  const items: WorkspaceSidebarTreeItem[] = []
  const emittedFolders = new Set<string>()

  for (const path of Object.keys(workspace.files).sort(compareWorkspacePaths)) {
    const relativePath = createWorkspaceRelativePath(workspace.rootPath, path)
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
      ...createWorkspaceSidebarFile({ workspace, path, activePath }),
      kind: 'file'
    })
  }

  return items
}

function createWorkspaceSidebarTreeFolder({
  workspace,
  relativePath
}: {
  workspace: WorkspaceState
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
  workspace: WorkspaceState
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

function normalizePath(path: string): string {
  return path.replace(/\\/g, '/')
}

function basename(path: string): string {
  const normalized = normalizePath(path).replace(/\/+$/u, '')
  return normalized.slice(normalized.lastIndexOf('/') + 1)
}

function pathDepth(relativePath: string): number {
  return relativePath.split('/').length - 1
}
