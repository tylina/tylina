import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'

const memoryResourcePathsByIndex = new WeakMap<object, readonly string[]>()

export function createWorkspaceSaveRecord(
  workspace: PersistedWorkspaceRecord
): PersistedWorkspaceRecord {
  return {
    rootPath: workspace.rootPath,
    entryModes: workspace.entryModes,
    mainFilePath: workspace.mainFilePath,
    ...(workspace.rootAccess ? { rootAccess: workspace.rootAccess } : {}),
    ...(workspace.diskRevision ? { diskRevision: workspace.diskRevision } : {}),
    activeSourceFilePath: workspace.activeSourceFilePath,
    ...(workspace.folders ? { folders: workspace.folders } : {}),
    ...(workspace.filePaths ? { filePaths: workspace.filePaths } : {}),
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
  const currentFolders = new Set(current.folders), previousFolders = new Set(previousDisk.folders), nextFolders = new Set(nextDisk.folders)
  return Array.from(paths).filter((path) => {
    const currentValue = readWorkspaceContent(current, path, currentFolders)
    const previousValue = readWorkspaceContent(previousDisk, path, previousFolders)
    const nextValue = readWorkspaceContent(nextDisk, path, nextFolders)
    return currentValue !== previousValue && nextValue !== previousValue && currentValue !== nextValue
  })
}

export function applyExternalWorkspaceConflictVersion({
  current,
  external,
  paths
}: {
  current: PersistedWorkspaceRecord
  external: PersistedWorkspaceRecord
  paths: readonly string[]
}): PersistedWorkspaceRecord {
  if (current.rootPath !== external.rootPath) return current

  const files = { ...current.files }
  const resources = { ...current.resources }
  const folders = new Set(current.folders ?? [])
  const filePaths = new Set(
    current.filePaths ?? [
      ...Object.keys(current.files),
      ...Object.keys(current.resources)
    ]
  )
  const externalPaths = new Set(
    external.filePaths ?? [
      ...Object.keys(external.files),
      ...Object.keys(external.resources)
    ]
  )
  for (const path of paths) {
    if (external.folders?.includes(path)) folders.add(path); else folders.delete(path)
    const externalFile = external.files[path]
    const externalResource = external.resources[path]
    if (externalFile) {
      files[path] = { ...externalFile }
      delete resources[path]
    } else if (externalResource) {
      resources[path] = { ...externalResource }
      delete files[path]
    } else {
      delete files[path]
      delete resources[path]
    }
    if (externalPaths.has(path)) filePaths.add(path)
    else filePaths.delete(path)
  }

  const mainFilePath = selectExistingConflictWorkspaceFilePath(
    files,
    current.mainFilePath,
    external.mainFilePath
  )
  const activeSourceFilePath = selectExistingConflictWorkspaceFilePath(
    files,
    current.activeSourceFilePath,
    external.activeSourceFilePath,
    mainFilePath
  )
  const { diskRevision: _currentDiskRevision, ...currentWithoutDiskRevision } = current
  return {
    ...currentWithoutDiskRevision,
    ...(external.diskRevision
      ? { diskRevision: external.diskRevision }
      : {}),
    mainFilePath,
    activeSourceFilePath,
    ...((current.folders || external.folders) ? { folders: [...folders] } : {}),
    filePaths: [...filePaths],
    files,
    resources
  }
}

export function listWorkspaceContentDifferences(
  left: PersistedWorkspaceRecord,
  right: PersistedWorkspaceRecord
): string[] {
  const paths = new Set([
    ...listWorkspaceContentPaths(left),
    ...listWorkspaceContentPaths(right)
  ])
  const leftFolders = new Set(left.folders), rightFolders = new Set(right.folders)
  return Array.from(paths).filter(
    (path) => readWorkspaceContent(left, path, leftFolders) !== readWorkspaceContent(right, path, rightFolders)
  )
}

function listWorkspaceContentPaths(workspace: PersistedWorkspaceRecord): string[] {
  return [
    ...(workspace.folders ?? []),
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
  path: string,
  folders: ReadonlySet<string>
): string | undefined {
  if (folders.has(path)) return 'directory'
  const file = workspace.files[path]
  if (file) return `text:${file.contents}`
  const resource = workspace.resources[path]
  return resource ? `resource:${resource.kind}:${resource.contentsBase64 ?? ''}` : undefined
}

function selectExistingConflictWorkspaceFilePath(
  files: PersistedWorkspaceRecord['files'],
  ...paths: Array<string | null>
): string | null {
  return paths.find((path): path is string => Boolean(path && files[path])) ?? null
}
