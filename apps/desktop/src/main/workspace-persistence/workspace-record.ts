import { createHash } from 'node:crypto'
import { open, readFile, readdir, stat } from 'node:fs/promises'
import { dirname, extname, join } from 'node:path'

import type { PersistedWorkspaceRecord } from '../../shared/workspace-persistence'
import { createWorkspaceResourceKind } from './normalization'
import { decodeEditableUtf8Text } from './text-content'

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
  const diskRevision = await createWorkspaceDiskRevision(entries)

  return {
    rootPath,
    mainFilePath,
    rootAccess: 'filesystem',
    diskRevision,
    activeSourceFilePath: mainFilePath,
    filePaths,
    ...(folders.length > 0 ? { folders } : {}),
    files,
    resources
  }
}

async function createWorkspaceDiskRevision(entries: ScannedWorkspaceEntry[]): Promise<string> {
  const hash = createHash('sha256')
  const fileEntries = entries.filter((entry) => entry.kind !== 'folder')
  const metadataByPath = new Map<string, Awaited<ReturnType<typeof stat>>>()
  for (let index = 0; index < fileEntries.length; index += 64) {
    const batch = fileEntries.slice(index, index + 64)
    const metadata = await Promise.all(batch.map((entry) => stat(entry.path)))
    batch.forEach((entry, batchIndex) => metadataByPath.set(entry.path, metadata[batchIndex]))
  }
  for (const entry of entries) {
    hash.update(entry.kind)
    hash.update('\0')
    hash.update(entry.path)
    hash.update('\0')
    if (entry.kind === 'resource' || entry.kind === 'text') {
      const metadata = metadataByPath.get(entry.path)
      if (!metadata) continue
      hash.update(String(metadata.size))
      hash.update('\0')
      hash.update(String(metadata.mtimeMs))
      hash.update('\0')
    }
  }
  return hash.digest('hex')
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

    const text = await readWorkspaceText(
      path,
      path.endsWith('.typ') || loadedFilePaths.has(path)
    )
    scannedEntries.push(
      text === null
        ? { path, kind: 'resource' }
        : { path, kind: 'text', ...(text.contents !== undefined ? { contents: text.contents } : {}) }
    )
  }
}

const TEXT_PROBE_BYTES = 64 * 1024
const LARGE_UNKNOWN_FILE_BYTES = 8 * 1024 * 1024

async function readWorkspaceText(
  path: string,
  loadContents: boolean
): Promise<{ contents?: string } | null> {
  const extension = extname(path).toLowerCase()
  if (KNOWN_BINARY_EXTENSIONS.has(extension)) {
    return null
  }

  const file = await open(path, 'r')
  try {
    const { size } = await file.stat()
    if (size > LARGE_UNKNOWN_FILE_BYTES && !KNOWN_TEXT_EXTENSIONS.has(extension)) {
      return null
    }
    const probe = Buffer.alloc(Math.min(size, TEXT_PROBE_BYTES))
    if (probe.length > 0) {
      await file.read(probe, 0, probe.length, 0)
    }
    if (decodeEditableUtf8Text(probe, path) === null) {
      return null
    }
  } finally {
    await file.close()
  }

  if (!loadContents) {
    return {}
  }
  const contents = decodeEditableUtf8Text(await readFile(path), path)
  return contents === null ? null : { contents }
}

const KNOWN_BINARY_EXTENSIONS = new Set([
  '.avif',
  '.bmp',
  '.gif',
  '.jpeg',
  '.jpg',
  '.otf',
  '.pdf',
  '.png',
  '.ttf',
  '.webp',
  '.woff',
  '.woff2'
])

const KNOWN_TEXT_EXTENSIONS = new Set([
  '.bib',
  '.c',
  '.cc',
  '.cpp',
  '.css',
  '.csv',
  '.h',
  '.hpp',
  '.html',
  '.js',
  '.json',
  '.jsx',
  '.md',
  '.mjs',
  '.mts',
  '.py',
  '.rs',
  '.svg',
  '.tex',
  '.toml',
  '.ts',
  '.tsx',
  '.txt',
  '.typ',
  '.yaml',
  '.yml'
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
