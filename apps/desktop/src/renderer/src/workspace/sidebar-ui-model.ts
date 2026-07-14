import type { WorkspaceSidebarTreeItem } from './ui-model'
import { createWorkspaceTreeAncestorRelativePaths } from './tree-expansion'

export function createVisibleWorkspaceTreeItems({
  treeItems,
  expandedFolderPaths,
  fileNameSearchQuery,
  fileContentSearchQuery
}: {
  treeItems: WorkspaceSidebarTreeItem[]
  expandedFolderPaths: ReadonlySet<string>
  fileNameSearchQuery: string
  fileContentSearchQuery: string
}): WorkspaceSidebarTreeItem[] {
  const normalizedFileNameQuery = normalizeWorkspaceSearchQuery(fileNameSearchQuery)
  const normalizedFileContentQuery = normalizeWorkspaceSearchQuery(fileContentSearchQuery)
  if (normalizedFileNameQuery || normalizedFileContentQuery) {
    const visibleFolderPaths = new Set<string>()
    const matchingItemPaths = new Set<string>()
    for (const item of treeItems) {
      if (!doesWorkspaceTreeItemMatchSearch(item, {
        normalizedFileNameQuery,
        normalizedFileContentQuery
      })) {
        continue
      }

      matchingItemPaths.add(item.path)
      for (const ancestor of createWorkspaceTreeAncestorRelativePaths(item.relativePath)) {
        const folder = treeItems.find(
          (candidate) => candidate.kind === 'folder' && candidate.relativePath === ancestor
        )
        if (folder) visibleFolderPaths.add(folder.path)
      }
    }

    return treeItems.filter((item) =>
      item.kind === 'folder'
        ? visibleFolderPaths.has(item.path) || matchingItemPaths.has(item.path)
        : matchingItemPaths.has(item.path)
    )
  }

  return treeItems.filter((item) =>
    isWorkspaceTreeItemVisibleByExpandedFolders(item, treeItems, expandedFolderPaths)
  )
}

export function createWorkspaceGroupMetaLabel(entryCount: number): string {
  return `${entryCount} workspace item${entryCount === 1 ? '' : 's'}`
}

function doesWorkspaceTreeItemMatchSearch(
  item: WorkspaceSidebarTreeItem,
  {
    normalizedFileNameQuery,
    normalizedFileContentQuery
  }: {
    normalizedFileNameQuery: string
    normalizedFileContentQuery: string
  }
): boolean {
  const matchesName =
    !normalizedFileNameQuery ||
    normalizeWorkspaceSearchQuery(item.name).includes(normalizedFileNameQuery) ||
    normalizeWorkspaceSearchQuery(item.relativePath).includes(normalizedFileNameQuery)
  const matchesContent =
    !normalizedFileContentQuery ||
    (item.kind === 'file' &&
      normalizeWorkspaceSearchQuery(item.searchContent ?? '').includes(normalizedFileContentQuery))
  return matchesName && matchesContent
}

function isWorkspaceTreeItemVisibleByExpandedFolders(
  item: WorkspaceSidebarTreeItem,
  treeItems: WorkspaceSidebarTreeItem[],
  expandedFolderPaths: ReadonlySet<string>
): boolean {
  for (const ancestor of createWorkspaceTreeAncestorRelativePaths(item.relativePath)) {
    const folder = treeItems.find(
      (candidate) => candidate.kind === 'folder' && candidate.relativePath === ancestor
    )
    if (folder && !expandedFolderPaths.has(folder.path)) return false
  }
  return true
}

function normalizeWorkspaceSearchQuery(value: string): string {
  return value.trim().toLowerCase()
}
