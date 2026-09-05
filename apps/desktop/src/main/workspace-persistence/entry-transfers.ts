import { cp, lstat, rename, rm } from 'node:fs/promises'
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

export async function importWorkspaceEntriesOnDisk({
  rootPath,
  sourcePaths,
  targetParentPath
}: {
  rootPath: string
  sourcePaths: string[]
  targetParentPath: string
}): Promise<boolean> {
  const root = resolve(rootPath)
  const targetParent = resolve(targetParentPath)
  if (!isPathInsideWorkspace({ rootPath: root, path: targetParent, allowRoot: true })) {
    return false
  }

  const parentStats = await lstat(targetParent).catch(() => null)
  if (!parentStats?.isDirectory()) {
    return false
  }

  const sources = Array.from(new Set(sourcePaths.map((path) => resolve(path))))
  if (sources.length === 0) {
    return false
  }

  const targets = sources.map((source) => join(targetParent, basename(source)))
  if (new Set(targets).size !== targets.length) {
    return false
  }

  for (let index = 0; index < sources.length; index += 1) {
    const source = sources[index]
    const target = targets[index]
    const sourceStats = await lstat(source).catch(() => null)
    if (
      !sourceStats ||
      (!sourceStats.isFile() && !sourceStats.isDirectory()) ||
      isPathInsideWorkspace({ rootPath: root, path: source, allowRoot: true }) ||
      await pathExists(target)
    ) {
      return false
    }
  }

  const copiedTargets: string[] = []
  try {
    for (let index = 0; index < sources.length; index += 1) {
      const target = targets[index]
      copiedTargets.push(target)
      await cp(sources[index], target, {
        recursive: true,
        force: false,
        errorOnExist: true,
        preserveTimestamps: true
      })
    }
    return true
  } catch {
    await Promise.all(
      copiedTargets.map((path) => rm(path, { recursive: true, force: true }))
    )
    return false
  }
}

async function pathExists(path: string): Promise<boolean> {
  return Boolean(await lstat(path).catch(() => null))
}
