import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'

export function mergeRecoveredWorkspace({
  recovered,
  disk
}: {
  recovered: PersistedWorkspaceRecord
  disk: PersistedWorkspaceRecord | null
}): PersistedWorkspaceRecord {
  if (!disk || disk.rootPath !== recovered.rootPath) return recovered

  const files = {
    ...disk.files,
    ...recovered.files
  }
  const folders = uniqueSorted([
    ...(disk.folders ?? []),
    ...(recovered.folders ?? [])
  ])
  const activeSourceFilePath =
    recovered.activeSourceFilePath && files[recovered.activeSourceFilePath]
      ? recovered.activeSourceFilePath
      : recovered.mainFilePath

  return {
    ...disk,
    ...recovered,
    ...(disk.diskRevision ? { diskRevision: disk.diskRevision } : {}),
    filePaths: uniqueSorted([
      ...(disk.filePaths ?? Object.keys(disk.files)),
      ...(recovered.filePaths ?? Object.keys(recovered.files))
    ]),
    ...(folders.length > 0 ? { folders } : {}),
    files,
    resources: {
      ...disk.resources,
      ...recovered.resources
    },
    activeSourceFilePath
  }
}

function uniqueSorted(paths: readonly string[]): string[] {
  return [...new Set(paths)].sort((left, right) => left.localeCompare(right, 'en'))
}
