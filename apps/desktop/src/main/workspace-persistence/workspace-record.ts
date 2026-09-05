import { randomUUID } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { dirname, extname, join } from 'node:path'

import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { createWorkspaceResourceKind } from './normalization'
import { decodeEditableUtf8Text } from '@tylina/editor-host/workspace-text-content'

export async function createWorkspaceRecordFromTypstFile(
  mainFilePath: string
): Promise<PersistedWorkspaceRecord | null> {
  try {
    const bytes = await readFile(mainFilePath)
    const contents = decodeEditableUtf8Text(bytes, mainFilePath)
    if (contents === null) {
      return null
    }
    return {
      rootPath: dirname(mainFilePath),
      mainFilePath,
      rootAccess: 'filesystem',
      activeSourceFilePath: mainFilePath,
      filePaths: [mainFilePath],
      files: {
        [mainFilePath]: { path: mainFilePath, contents }
      },
      resources: {}
    }
  } catch {
    return null
  }
}

export async function createWorkspaceRecordFromFolder(
  rootPath: string,
  preferredMainFilePath: string | null,
  loadedFilePaths: readonly string[] = []
): Promise<PersistedWorkspaceRecord | null> {
  const entries = await scanWorkspaceFolder(
    rootPath,
    new Set([
      ...loadedFilePaths,
      ...(preferredMainFilePath ? [preferredMainFilePath] : [])
    ])
  )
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
    if (entry.kind !== 'text' || entry.contents === undefined) continue
    files[entry.path] = { path: entry.path, contents: entry.contents }
  }
  const filePaths = entries
    .filter((entry) => entry.kind === 'text')
    .map((entry) => entry.path)

  const resources: PersistedWorkspaceRecord['resources'] = {}
  for (const entry of entries) {
    if (entry.kind !== 'resource') continue
    resources[entry.path] = {
      path: entry.path,
      kind: createWorkspaceResourceKind(entry.path) ?? 'other',
      ...(entry.contentsBase64 ? { contentsBase64: entry.contentsBase64 } : {})
    }
  }
  const folders = entries
    .filter((entry) => entry.kind === 'folder')
    .map((entry) => entry.path)

  return {
    rootPath,
    mainFilePath,
    rootAccess: 'filesystem',
    diskRevision: randomUUID(),
    activeSourceFilePath: mainFilePath,
    filePaths,
    ...(folders.length > 0 ? { folders } : {}),
    files,
    resources
  }
}

type ScannedWorkspaceEntry =
  | { path: string; kind: 'folder' }
  | { path: string; kind: 'text'; contents?: string }
  | { path: string; kind: 'resource'; contentsBase64?: string }

async function scanWorkspaceFolder(
  rootPath: string,
  loadedFilePaths: ReadonlySet<string>
): Promise<ScannedWorkspaceEntry[]> {
  const scannedEntries: ScannedWorkspaceEntry[] = []
  await scanWorkspaceFolderInto(rootPath, loadedFilePaths, scannedEntries)
  return scannedEntries.sort((left, right) => comparePath(left.path, right.path))
}

async function scanWorkspaceFolderInto(
  currentPath: string,
  loadedFilePaths: ReadonlySet<string>,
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
      await scanWorkspaceFolderInto(path, loadedFilePaths, scannedEntries)
      continue
    }
    if (!entry.isFile()) continue

    const text = await readWorkspaceText(path, loadedFilePaths.has(path))
    scannedEntries.push(
      text === null
        ? { path, kind: 'resource' }
        : { path, kind: 'text', ...(text.contents !== undefined ? { contents: text.contents } : {}) }
    )
  }
}

async function readWorkspaceText(
  path: string,
  loadContents: boolean
): Promise<{ contents?: string } | null> {
  const extension = extname(path).toLowerCase()
  if (KNOWN_BINARY_EXTENSIONS.has(extension)) {
    return null
  }

  if (!loadContents) {
    return {}
  }
  const contents = decodeEditableUtf8Text(await readFile(path), path)
  return contents === null ? null : { contents }
}

const KNOWN_BINARY_EXTENSIONS = new Set([
  '.7z',
  '.avif',
  '.avi',
  '.bin',
  '.bmp',
  '.class',
  '.dll',
  '.dmg',
  '.doc',
  '.docx',
  '.eot',
  '.exe',
  '.gif',
  '.gz',
  '.ico',
  '.jar',
  '.jpeg',
  '.jpg',
  '.mov',
  '.mp3',
  '.mp4',
  '.o',
  '.obj',
  '.otf',
  '.pdf',
  '.png',
  '.ppt',
  '.pptx',
  '.rar',
  '.so',
  '.tar',
  '.tgz',
  '.ttf',
  '.wav',
  '.webp',
  '.woff',
  '.woff2',
  '.xls',
  '.xlsx',
  '.zip'
])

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
