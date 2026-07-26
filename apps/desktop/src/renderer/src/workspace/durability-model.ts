import type { PersistedWorkspaceRecord } from '../../../shared/workspace-persistence'

const memoryResourcePathsByIndex = new WeakMap<object, readonly string[]>()

export function createWorkspaceSaveRecord(
  workspace: PersistedWorkspaceRecord
): PersistedWorkspaceRecord {
  return {
    rootPath: workspace.rootPath,
    mainFilePath: workspace.mainFilePath,
    ...(workspace.rootAccess ? { rootAccess: workspace.rootAccess } : {}),
    ...(workspace.diskRevision ? { diskRevision: workspace.diskRevision } : {}),
    activeSourceFilePath: workspace.activeSourceFilePath,
    ...(workspace.documentFileNavigationPolicy
      ? { documentFileNavigationPolicy: workspace.documentFileNavigationPolicy }
      : {}),
    files: workspace.files,
    resources: Object.fromEntries(
      listMemoryResourcePaths(workspace.resources).map((path) => [
        path,
        workspace.resources[path]
      ])
    )
  }
}

export function isWorkspaceContentDirty({
  current,
  baseline
}: {
  current: PersistedWorkspaceRecord
  baseline: PersistedWorkspaceRecord | null
}): boolean {
  if (!baseline || current.rootPath !== baseline.rootPath) return true
  return listWorkspaceContentDifferences(current, baseline).length > 0
}

export function findConcurrentWorkspaceChanges({
  current,
  previousDisk,
  nextDisk
}: {
  current: PersistedWorkspaceRecord
  previousDisk: PersistedWorkspaceRecord
  nextDisk: PersistedWorkspaceRecord
}): string[] {
  if (
    current.rootPath !== previousDisk.rootPath ||
    current.rootPath !== nextDisk.rootPath
  ) {
    return []
  }

  const paths = new Set([
    ...listWorkspaceContentPaths(current),
    ...listWorkspaceContentPaths(previousDisk),
    ...listWorkspaceContentPaths(nextDisk)
  ])
  return Array.from(paths).filter((path) => {
    const currentValue = readWorkspaceContent(current, path)
    const previousValue = readWorkspaceContent(previousDisk, path)
    const nextValue = readWorkspaceContent(nextDisk, path)
    return currentValue !== previousValue && nextValue !== previousValue && currentValue !== nextValue
  })
}

export function listWorkspaceContentDifferences(
  left: PersistedWorkspaceRecord,
  right: PersistedWorkspaceRecord
): string[] {
  const paths = new Set([
    ...listWorkspaceContentPaths(left),
    ...listWorkspaceContentPaths(right)
  ])
  return Array.from(paths).filter(
    (path) => readWorkspaceContent(left, path) !== readWorkspaceContent(right, path)
  )
}

function listWorkspaceContentPaths(workspace: PersistedWorkspaceRecord): string[] {
  return [
    ...Object.keys(workspace.files),
    ...listMemoryResourcePaths(workspace.resources)
  ]
}

function listMemoryResourcePaths(
  resources: PersistedWorkspaceRecord['resources']
): readonly string[] {
  const cached = memoryResourcePathsByIndex.get(resources)
  if (cached) return cached
  const paths = Object.entries(resources).flatMap(([path, resource]) =>
    resource.contentsBase64 === undefined ? [] : [path]
  )
  memoryResourcePathsByIndex.set(resources, paths)
  return paths
}

function readWorkspaceContent(
  workspace: PersistedWorkspaceRecord,
  path: string
): string | undefined {
  const file = workspace.files[path]
  if (file) return `text:${file.contents}`
  const resource = workspace.resources[path]
  return resource ? `resource:${resource.kind}:${resource.contentsBase64 ?? ''}` : undefined
}
