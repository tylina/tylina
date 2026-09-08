import { lstat, rename } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'

import type { WorkspacePathMove } from '@tylina/editor-host/workspace-persistence'
import { isPathInsideWorkspace } from './path-boundary'

export async function moveWorkspaceEntryOnDisk({
  rootPath,
  sourcePath,
  targetParentPath
}: {
  rootPath: string
  sourcePath: string
  targetParentPath: string
}): Promise<WorkspacePathMove | null> {
  const root = resolve(rootPath)
  const source = resolve(sourcePath)
  const targetParent = resolve(targetParentPath)
  if (
    !isPathInsideWorkspace({ rootPath: root, path: source, allowRoot: false }) ||
    !isPathInsideWorkspace({ rootPath: root, path: targetParent, allowRoot: true }) ||
    source === targetParent ||
    isPathInsideWorkspace({ rootPath: source, path: targetParent, allowRoot: true })
  ) {
    return null
  }

  const target = join(targetParent, basename(source))
  if (target === source || await pathExists(target)) {
    return null
  }

  const [sourceStats, parentStats] = await Promise.all([
    lstat(source).catch(() => null),
    lstat(targetParent).catch(() => null)
  ])
  if (!sourceStats || !parentStats?.isDirectory()) {
    return null
  }

  await rename(source, target)
  return { fromPath: source, toPath: target }
}

async function pathExists(path: string): Promise<boolean> {
  return Boolean(await lstat(path).catch(() => null))
}
