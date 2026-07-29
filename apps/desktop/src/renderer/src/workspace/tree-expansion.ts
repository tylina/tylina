import type { WorkspaceSidebarTreeItem, WorkspaceSidebarWorkspace } from './ui-model'

export function createActiveWorkspaceFileExpansionKey(
  workspaces: WorkspaceSidebarWorkspace[]
): string {
  return JSON.stringify(
    workspaces.map((workspace) => {
      const file = createWorkspaceExpansionFile(workspace)
      return [workspace.id, file?.path ?? '', ...createExistingAncestorFolderPaths(workspace, file)]
    })
  )
}

export function revealActiveWorkspaceFileAncestors(
  currentPaths: ReadonlySet<string>,
  workspaces: WorkspaceSidebarWorkspace[]
): ReadonlySet<string> {
  const requiredPaths = new Set(
    workspaces.flatMap((workspace) => {
      const file = createWorkspaceExpansionFile(workspace)
      return createExistingAncestorFolderPaths(workspace, file)
    })
  )

  if ([...requiredPaths].every((path) => currentPaths.has(path))) {
    return currentPaths
  }

  return new Set([...currentPaths, ...requiredPaths])
}

export function revealWorkspaceFileAncestors(
  currentPaths: ReadonlySet<string>,
  workspace: WorkspaceSidebarWorkspace,
  filePath: string
): ReadonlySet<string> {
  const file = workspace.treeItems.find(
    (item) => item.kind === 'file' && item.path === filePath
  )
  const requiredPaths = createExistingAncestorFolderPaths(workspace, file ?? null)
  if (requiredPaths.every((path) => currentPaths.has(path))) {
    return currentPaths
  }
  return new Set([...currentPaths, ...requiredPaths])
}

export function createWorkspaceTreeActiveRepresentativePath(
  workspace: WorkspaceSidebarWorkspace,
  visibleTreeItemPaths: ReadonlySet<string>
): string | null {
  const file = createWorkspaceExpansionFile(workspace)
  if (!file || file.kind !== 'file') {
    return null
  }

  if (visibleTreeItemPaths.has(file.path)) {
    return file.path
  }

  const ancestors = createWorkspaceTreeAncestorRelativePaths(file.relativePath).reverse()
  for (const ancestor of ancestors) {
    const folder = workspace.treeItems.find(
      (item) => item.kind === 'folder' && item.relativePath === ancestor
    )
    if (folder && visibleTreeItemPaths.has(folder.path)) {
      return folder.path
    }
  }

  return null
}

export function createWorkspaceTreeAncestorRelativePaths(relativePath: string): string[] {
  const segments = relativePath.split('/').filter(Boolean)
  const ancestors: string[] = []
  for (let index = 1; index < segments.length; index += 1) {
    ancestors.push(segments.slice(0, index).join('/'))
  }
  return ancestors
}

function createWorkspaceExpansionFile(
  workspace: WorkspaceSidebarWorkspace
): WorkspaceSidebarTreeItem | null {
  return (
    workspace.treeItems.find((item) => item.kind === 'file' && item.isActive) ??
    workspace.treeItems.find(
      (item) => item.kind === 'file' && item.path === workspace.mainFilePath
    ) ??
    null
  )
}

function createExistingAncestorFolderPaths(
  workspace: WorkspaceSidebarWorkspace,
  file: WorkspaceSidebarTreeItem | null
): string[] {
  if (!file || file.kind !== 'file') {
    return []
  }

  const ancestorRelativePaths = new Set(
    createWorkspaceTreeAncestorRelativePaths(file.relativePath)
  )
  return workspace.treeItems.flatMap((item) =>
    item.kind === 'folder' && ancestorRelativePaths.has(item.relativePath) ? [item.path] : []
  )
}
