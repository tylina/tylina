import { readFile, readdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import type { PersistedWorkspaceRecord } from '../../shared/workspace-persistence'
import { createWorkspaceResourceKind } from './normalization'
import { decodeEditableUtf8Text } from './text-content'

export async function createWorkspaceRecordFromTypstFile(
  mainFilePath: string
): Promise<PersistedWorkspaceRecord | null> {
  try {
    return await createWorkspaceRecordFromFolder(dirname(mainFilePath), mainFilePath)
  } catch {
    return null
  }
}

export async function createWorkspaceRecordFromFolder(
  rootPath: string,
  preferredMainFilePath: string | null
): Promise<PersistedWorkspaceRecord | null> {
  const entries = await scanWorkspaceFolder(rootPath)
  const typFiles = entries
    .filter((entry) => entry.kind === 'text' && entry.path.endsWith('.typ'))
    .map((entry) => entry.path)
    .sort(comparePath)
  const mainFilePath =
    preferredMainFilePath && typFiles.includes(preferredMainFilePath)
      ? preferredMainFilePath
      : null

  const files: PersistedWorkspaceRecord['files'] = {}
  for (const entry of entries) {
    if (entry.kind !== 'text') continue
    files[entry.path] = { path: entry.path, contents: entry.contents }
  }

  const resources: PersistedWorkspaceRecord['resources'] = {}
  for (const entry of entries) {
    if (entry.kind !== 'resource') continue
    resources[entry.path] = {
      path: entry.path,
      kind: createWorkspaceResourceKind(entry.path) ?? 'other',
      contentsBase64: entry.contentsBase64
    }
  }
  const folders = entries
    .filter((entry) => entry.kind === 'folder')
    .map((entry) => entry.path)

  return {
    rootPath,
    mainFilePath,
    activeSourceFilePath: mainFilePath,
    ...(folders.length > 0 ? { folders } : {}),
    files,
    resources
  }
}

type ScannedWorkspaceEntry =
  | { path: string; kind: 'folder' }
  | { path: string; kind: 'text'; contents: string }
  | { path: string; kind: 'resource'; contentsBase64: string }

async function scanWorkspaceFolder(rootPath: string): Promise<ScannedWorkspaceEntry[]> {
  const scannedEntries: ScannedWorkspaceEntry[] = []
  await scanWorkspaceFolderInto(rootPath, scannedEntries)
  return scannedEntries.sort((left, right) => comparePath(left.path, right.path))
}

async function scanWorkspaceFolderInto(
  currentPath: string,
  scannedEntries: ScannedWorkspaceEntry[]
): Promise<void> {
  const directoryEntries = await readdir(currentPath, { withFileTypes: true })
  for (const entry of directoryEntries.sort((left, right) =>
    left.name.localeCompare(right.name, 'en')
  )) {
    if (entry.name === '.git' || shouldSkipWorkspaceDirectory(entry.name)) {
      continue
    }

    const path = join(currentPath, entry.name)
    if (entry.isDirectory()) {
      scannedEntries.push({ path, kind: 'folder' })
      await scanWorkspaceFolderInto(path, scannedEntries)
      continue
    }
    if (!entry.isFile()) continue

    const bytes = await readFile(path)
    const text = decodeEditableUtf8Text(bytes, path)
    scannedEntries.push(
      text === null
        ? { path, kind: 'resource', contentsBase64: bytes.toString('base64') }
        : { path, kind: 'text', contents: text }
    )
  }
}

function shouldSkipWorkspaceDirectory(name: string): boolean {
  return (
    name === 'node_modules' ||
    name === 'target' ||
    name === 'dist' ||
    name === 'build' ||
    name === 'out'
  )
}

function comparePath(left: string, right: string): number {
  return left.localeCompare(right, 'en')
}
