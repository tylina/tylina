import { randomUUID } from 'node:crypto'
import { readdir, readFile, stat } from 'node:fs/promises'
import { extname, join } from 'node:path'

import {
  createWorkspaceState
} from '@tylina/document-intelligence'

import { createTylinaMcpDisplayRelativePath } from '@tylina/agent-tools/workspace-paths'
import type { TylinaMcpWorkspaceSnapshot } from '@tylina/agent-tools/ports'

const MAX_WORKSPACE_FILES = 20_000

export async function loadTylinaMcpWorkspaceSnapshot({
  rootPath,
  mainFilePath,
  materializedSourceFilePath = mainFilePath,
  sha256
}: {
  rootPath: string
  mainFilePath: string | null
  materializedSourceFilePath?: string | null
  sha256(value: string | Uint8Array): string
}): Promise<TylinaMcpWorkspaceSnapshot> {
  const filePaths = await collectWorkspaceFilePaths(rootPath)
  const sourceFileCount = filePaths.filter(
    (path) => extname(path).toLocaleLowerCase() === '.typ'
  ).length
  const mainFileRelativePath = mainFilePath
    ? createTylinaMcpDisplayRelativePath(rootPath, mainFilePath)
    : null
  if (!mainFilePath || !filePaths.includes(mainFilePath)) {
    return {
      workspace: null,
      mainFileRelativePath,
      mainFileSha256: null,
      sourceFileCount,
      resourceFileCount: filePaths.length - sourceFileCount
    }
  }
  if (
    materializedSourceFilePath &&
    (
      extname(materializedSourceFilePath).toLocaleLowerCase() !== '.typ' ||
      !filePaths.includes(materializedSourceFilePath)
    )
  ) {
    throw new Error('The requested Typst source is not a workspace file')
  }
  const sourcePaths = [...new Set([
    mainFilePath,
    ...(materializedSourceFilePath ? [materializedSourceFilePath] : [])
  ])]
  const sourceEntries = await Promise.all(sourcePaths.map(async (path) => [
    path,
    await readFile(path, 'utf8')
  ] as const))
  const files = Object.fromEntries(sourceEntries)
  const mainSource = files[mainFilePath]
  return {
    workspace: createWorkspaceState({
      rootPath,
      mainFilePath,
      rootAccess: 'filesystem',
      diskRevision: randomUUID(),
      filePaths,
      files
    }),
    mainFileRelativePath,
    mainFileSha256: sha256(mainSource),
    sourceFileCount,
    resourceFileCount: filePaths.length - sourceFileCount
  }
}

async function collectWorkspaceFilePaths(rootPath: string): Promise<string[]> {
  const root = await stat(rootPath)
  if (!root.isDirectory()) {
    throw new Error('Tylina MCP workspace root is not a directory')
  }
  const paths: string[] = []
  const pending = [rootPath]
  while (pending.length > 0) {
    const directoryPath = pending.pop()
    if (!directoryPath) break
    const entries = await readdir(directoryPath, { withFileTypes: true })
    entries.sort((left, right) => left.name.localeCompare(right.name, 'en'))
    for (const entry of entries) {
      const path = join(directoryPath, entry.name)
      if (entry.isDirectory()) {
        pending.push(path)
      } else if (entry.isFile()) {
        paths.push(path)
        if (paths.length > MAX_WORKSPACE_FILES) {
          throw new Error(
            `Tylina MCP workspace contains more than ${MAX_WORKSPACE_FILES} files`
          )
        }
      }
    }
  }
  return paths.sort((left, right) => left.localeCompare(right, 'en'))
}
