import type { WorkspaceSidebarTreeItem } from './ui-model'
import { createWorkspaceTreeAncestorRelativePaths } from './tree-expansion'

export function createVisibleWorkspaceTreeItems({
  treeItems,
  expandedFolderPaths,
  fileNameSearchQuery,
  fileContentSearchQuery,
  workspaceRootPath,
  resolveFileSearchContent
}: {
  treeItems: WorkspaceSidebarTreeItem[]
  expandedFolderPaths: ReadonlySet<string>
  fileNameSearchQuery: string
  fileContentSearchQuery: string
  workspaceRootPath?: string
  resolveFileSearchContent?: (
    workspaceRootPath: string,
    filePath: string
  ) => string | undefined
}): WorkspaceSidebarTreeItem[] {
  const normalizedFileNameQuery = normalizeWorkspaceSearchQuery(fileNameSearchQuery)
  const normalizedFileContentQuery = normalizeWorkspaceSearchQuery(fileContentSearchQuery)
  const folderPathsByRelativePath = createWorkspaceFolderPathsByRelativePath(treeItems)
  if (normalizedFileNameQuery || normalizedFileContentQuery) {
    const visibleFolderPaths = new Set<string>()
    const matchingItemPaths = new Set<string>()
    for (const item of treeItems) {
      if (!doesWorkspaceTreeItemMatchSearch(item, {
        normalizedFileNameQuery,
        normalizedFileContentQuery,
        searchContent:
          item.kind === 'file' && workspaceRootPath && resolveFileSearchContent
            ? resolveFileSearchContent(workspaceRootPath, item.path)
            : undefined
      })) {
        continue
      }

      matchingItemPaths.add(item.path)
      for (const ancestor of createWorkspaceTreeAncestorRelativePaths(item.relativePath)) {
        const folderPath = folderPathsByRelativePath.get(ancestor)
        if (folderPath) visibleFolderPaths.add(folderPath)
      }
    }

    return treeItems.filter((item) =>
      item.kind === 'folder'
        ? visibleFolderPaths.has(item.path) || matchingItemPaths.has(item.path)
        : matchingItemPaths.has(item.path)
    )
  }

  return treeItems.filter((item) =>
    isWorkspaceTreeItemVisibleByExpandedFolders(
      item,
      folderPathsByRelativePath,
      expandedFolderPaths
    )
  )
}

export function createWorkspaceGroupMetaLabel(entryCount: number): string {
  return `${entryCount} workspace item${entryCount === 1 ? '' : 's'}`
}

function doesWorkspaceTreeItemMatchSearch(
  item: WorkspaceSidebarTreeItem,
  {
    normalizedFileNameQuery,
    normalizedFileContentQuery,
    searchContent
  }: {
    normalizedFileNameQuery: string
    normalizedFileContentQuery: string
    searchContent?: string
  }
): boolean {
  const matchesName =
    !normalizedFileNameQuery ||
    normalizeWorkspaceSearchQuery(item.name).includes(normalizedFileNameQuery) ||
    normalizeWorkspaceSearchQuery(item.relativePath).includes(normalizedFileNameQuery)
  const matchesContent =
    !normalizedFileContentQuery ||
    (item.kind === 'file' &&
      normalizeWorkspaceSearchQuery(searchContent ?? item.searchContent ?? '')
        .includes(normalizedFileContentQuery))
  return matchesName && matchesContent
}

function isWorkspaceTreeItemVisibleByExpandedFolders(
  item: WorkspaceSidebarTreeItem,
  folderPathsByRelativePath: ReadonlyMap<string, string>,
  expandedFolderPaths: ReadonlySet<string>
): boolean {
  for (const ancestor of createWorkspaceTreeAncestorRelativePaths(item.relativePath)) {
    const folderPath = folderPathsByRelativePath.get(ancestor)
    if (folderPath && !expandedFolderPaths.has(folderPath)) return false
  }
  return true
}

function createWorkspaceFolderPathsByRelativePath(
  treeItems: WorkspaceSidebarTreeItem[]
): ReadonlyMap<string, string> {
  return new Map(
    treeItems.flatMap((item) =>
      item.kind === 'folder' ? [[item.relativePath, item.path] as const] : []
    )
  )
}

function normalizeWorkspaceSearchQuery(value: string): string {
  return value.trim().toLowerCase()
}
