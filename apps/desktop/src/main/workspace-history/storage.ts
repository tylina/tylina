import { createHash } from 'node:crypto'
import { cp, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, posix, win32 } from 'node:path'

import type {
  WorkspaceHistoryAgentEditReference,
  WorkspaceHistoryEntry,
  WorkspaceHistoryRecordRequest
} from '@tylina/editor-host/workspace-history'
import {
  WORKSPACE_HISTORY_MAX_FILES_PER_SNAPSHOT,
  WORKSPACE_HISTORY_MAX_PATH_BYTES,
  WORKSPACE_HISTORY_MAX_SNAPSHOT_BYTES
} from '@tylina/editor-host/workspace-history'
import { normalizeWorkspaceAgentId } from '@tylina/editor-host/workspace-agent'

const HISTORY_SNAPSHOT_VERSION = 2
const HISTORY_OBJECT_HASH_PATTERN = /^[a-f0-9]{64}$/u
const HISTORY_WORKSPACE_KEY_PATTERN = /^[a-f0-9]{64}$/u

export interface WorkspaceHistoryRetentionLimits {
  maxEntries: number
  maxFilesPerSnapshot: number
  maxSnapshotBytes: number
  maxManifestFileBytes: number
  maxWorkspaceBytes: number
  maxTotalBytes: number
}

export const DEFAULT_WORKSPACE_HISTORY_RETENTION: WorkspaceHistoryRetentionLimits = {
  maxEntries: 50,
  maxFilesPerSnapshot: WORKSPACE_HISTORY_MAX_FILES_PER_SNAPSHOT,
  maxSnapshotBytes: WORKSPACE_HISTORY_MAX_SNAPSHOT_BYTES,
  maxManifestFileBytes: 1024 * 1024,
  maxWorkspaceBytes: 64 * 1024 * 1024,
  maxTotalBytes: 512 * 1024 * 1024
}

export interface MaterializedWorkspaceHistorySnapshot {
  rootPath: string
  mainFilePath: string
  files: Record<string, string>
}

interface StoredWorkspaceHistoryObjectReference {
  hash: string
  byteLength: number
}

export interface StoredWorkspaceHistoryManifest {
  version: typeof HISTORY_SNAPSHOT_VERSION
  rootPath: string
  mainFilePath: string
  files: Record<string, StoredWorkspaceHistoryObjectReference>
}

export interface WorkspaceHistoryStoragePaths {
  workspaceDir: string
  indexPath: string
  snapshotsDir: string
  objectsDir: string
  snapshotPath(id: string): string
  objectPath(hash: string): string
}

export function createWorkspaceHistoryStoragePaths(
  historyDirPath: string,
  rootPath: string
): WorkspaceHistoryStoragePaths {
  const workspaceKey = createHash('sha256').update(rootPath).digest('hex')
  const workspaceDir = join(historyDirPath, workspaceKey)
  const snapshotsDir = join(workspaceDir, 'snapshots')
  const objectsDir = join(workspaceDir, 'objects')
  return {
    workspaceDir,
    indexPath: join(workspaceDir, 'index.json'),
    snapshotsDir,
    objectsDir,
    snapshotPath: (id) => join(snapshotsDir, `${id}.json`),
    objectPath: (hash) => join(objectsDir, hash)
  }
}

export function normalizeWorkspaceHistorySnapshot(
  request: WorkspaceHistoryRecordRequest,
  limits: WorkspaceHistoryRetentionLimits
): (WorkspaceHistoryRecordRequest & { rootPath: string; mainFilePath: string }) | null {
  const rootPath = normalizeRootPath(request.rootPath)
  const mainFilePath = normalizeWorkspaceHistoryPath(rootPath, request.mainFilePath)
  const agentEdit = request.agentEdit && rootPath
    ? normalizeWorkspaceHistoryAgentEditReference(request.agentEdit, rootPath)
    : null
  if (
    !rootPath ||
    !mainFilePath ||
    (request.agentEdit !== undefined && !agentEdit) ||
    !Number.isInteger(request.sourceRevision) ||
    request.sourceRevision < 0 ||
    !request.files ||
    typeof request.files !== 'object'
  ) return null

  const entries = Object.entries(request.files)
  if (entries.length === 0 || entries.length > limits.maxFilesPerSnapshot) return null
  const files: Record<string, string> = {}
  let byteLength = 0
  let pathByteLength = 0
  for (const [path, contents] of entries.sort(([left], [right]) =>
    left.localeCompare(right, 'en')
  )) {
    const normalizedPath = normalizeWorkspaceHistoryPath(rootPath, path)
    if (!normalizedPath || typeof contents !== 'string') return null
    const currentPathByteLength = Buffer.byteLength(normalizedPath, 'utf8')
    pathByteLength += currentPathByteLength
    if (pathByteLength > WORKSPACE_HISTORY_MAX_PATH_BYTES) return null
    byteLength += currentPathByteLength + Buffer.byteLength(contents, 'utf8')
    if (byteLength > limits.maxSnapshotBytes) return null
    files[normalizedPath] = contents
  }
  if (!(mainFilePath in files)) return null
  return {
    rootPath,
    mainFilePath,
    sourceRevision: request.sourceRevision,
    files,
    ...(request.mode === 'checkpoint' ? { mode: 'checkpoint' as const } : {}),
    ...(agentEdit ? { agentEdit } : {})
  }
}

export function normalizeWorkspaceHistoryAgentEditReference(
  value: unknown,
  rootPath: string
): WorkspaceHistoryAgentEditReference | null {
  if (!value || typeof value !== 'object') return null
  const reference = value as Partial<WorkspaceHistoryAgentEditReference>
  const agentId = normalizeWorkspaceAgentId(reference.agentId)
  const agentSessionId = normalizeWorkspaceAgentId(reference.agentSessionId)
  const toolCallId = normalizeWorkspaceAgentId(reference.toolCallId)
  const filePath = typeof reference.filePath === 'string'
    ? normalizeWorkspaceHistoryPath(rootPath, reference.filePath)
    : null
  return agentId && agentSessionId && toolCallId && filePath
    ? { agentId, agentSessionId, toolCallId, filePath }
    : null
}

export function createWorkspaceHistoryContentHash(
  snapshot: WorkspaceHistoryRecordRequest
): string {
  const hash = createHash('sha256')
  const pathApi = pathApiFor(snapshot.rootPath)
  const files = Object.entries(snapshot.files).map(([path, contents]) => ({
    path: pathApi.relative(snapshot.rootPath, path),
    contents
  })).sort((left, right) => left.path.localeCompare(right.path, 'en'))
  for (const file of files) {
    updateLengthDelimitedHash(hash, file.path)
    updateLengthDelimitedHash(hash, file.contents)
  }
  return hash.digest('hex')
}

export async function writeWorkspaceHistorySnapshot(
  paths: WorkspaceHistoryStoragePaths,
  id: string,
  snapshot: MaterializedWorkspaceHistorySnapshot
): Promise<StoredWorkspaceHistoryManifest> {
  const files: Record<string, StoredWorkspaceHistoryObjectReference> = {}
  for (const [path, contents] of Object.entries(snapshot.files)) {
    const hash = createHash('sha256').update(contents).digest('hex')
    const byteLength = Buffer.byteLength(contents, 'utf8')
    await writeHistoryObject(paths.objectPath(hash), contents, byteLength)
    files[path] = { hash, byteLength }
  }
  const manifest: StoredWorkspaceHistoryManifest = {
    version: HISTORY_SNAPSHOT_VERSION,
    rootPath: snapshot.rootPath,
    mainFilePath: snapshot.mainFilePath,
    files
  }
  await writeJsonAtomic(paths.snapshotPath(id), manifest)
  return manifest
}

export async function readWorkspaceHistorySnapshot(
  paths: WorkspaceHistoryStoragePaths,
  id: string,
  rootPath: string,
  limits: WorkspaceHistoryRetentionLimits
): Promise<MaterializedWorkspaceHistorySnapshot | null> {
  const manifest = await readWorkspaceHistoryManifest(paths, id, rootPath, limits)
  if (!manifest) return null
  const files: Record<string, string> = {}
  for (const [path, reference] of Object.entries(manifest.files)) {
    try {
      const contents = await readFile(paths.objectPath(reference.hash), 'utf8')
      if (
        Buffer.byteLength(contents, 'utf8') !== reference.byteLength ||
        createHash('sha256').update(contents).digest('hex') !== reference.hash
      ) return null
      files[path] = contents
    } catch {
      return null
    }
  }
  return { rootPath, mainFilePath: manifest.mainFilePath, files }
}

export async function readWorkspaceHistoryManifest(
  paths: WorkspaceHistoryStoragePaths,
  id: string,
  rootPath: string,
  limits: WorkspaceHistoryRetentionLimits
): Promise<StoredWorkspaceHistoryManifest | null> {
  const snapshotPath = paths.snapshotPath(id)
  try {
    const snapshotStat = await stat(snapshotPath)
    if (snapshotStat.size > limits.maxManifestFileBytes) return null
    const parsed = JSON.parse(await readFile(snapshotPath, 'utf8')) as unknown
    return normalizeWorkspaceHistoryManifest(parsed, rootPath, limits)
  } catch {
    return null
  }
}

export async function compactWorkspaceHistory({
  paths,
  rootPath,
  entries,
  limits
}: {
  paths: WorkspaceHistoryStoragePaths
  rootPath: string
  entries: WorkspaceHistoryEntry[]
  limits: WorkspaceHistoryRetentionLimits
}): Promise<WorkspaceHistoryEntry[]> {
  const candidates = selectRetentionCandidates(entries, limits.maxEntries)
  const priority = [
    ...(candidates.at(-1) ? [candidates.at(-1)!] : []),
    ...(candidates.length > 1 ? [candidates[0]!] : []),
    ...candidates.slice(1, -1).reverse()
  ]
  const keptIds = new Set<string>()
  const referencedObjects = new Map<string, number>()
  let usedBytes = 0

  for (const entry of priority) {
    const manifest = await readWorkspaceHistoryManifest(paths, entry.id, rootPath, limits)
    if (!manifest) continue
    const manifestBytes = await stat(paths.snapshotPath(entry.id))
      .then((value) => value.size)
      .catch(() => 0)
    let additionalBytes = manifestBytes
    for (const reference of Object.values(manifest.files)) {
      if (!referencedObjects.has(reference.hash)) additionalBytes += reference.byteLength
    }
    if (keptIds.size > 0 && usedBytes + additionalBytes > limits.maxWorkspaceBytes) continue
    keptIds.add(entry.id)
    usedBytes += additionalBytes
    for (const reference of Object.values(manifest.files)) {
      referencedObjects.set(reference.hash, reference.byteLength)
    }
  }

  const keptEntries = entries.filter((entry) => keptIds.has(entry.id))
  await Promise.all(entries.filter((entry) => !keptIds.has(entry.id)).map((entry) =>
    rm(paths.snapshotPath(entry.id), { force: true })
  ))
  await removeUnreferencedHistoryObjects(paths, new Set(referencedObjects.keys()))
  return keptEntries
}

export async function copyWorkspaceHistoryObjects(
  fromPaths: WorkspaceHistoryStoragePaths,
  toPaths: WorkspaceHistoryStoragePaths
): Promise<void> {
  try {
    await cp(fromPaths.objectsDir, toPaths.objectsDir, { recursive: true, force: true })
  } catch (error) {
    if (!isNodeErrorCode(error, 'ENOENT')) throw error
  }
}

export function moveWorkspaceHistoryManifest(
  manifest: StoredWorkspaceHistoryManifest,
  toRootPath: string
): StoredWorkspaceHistoryManifest | null {
  const mainFilePath = moveWorkspaceHistoryPath(
    manifest.rootPath,
    toRootPath,
    manifest.mainFilePath
  )
  if (!mainFilePath) return null
  const files: StoredWorkspaceHistoryManifest['files'] = {}
  for (const [path, reference] of Object.entries(manifest.files)) {
    const movedPath = moveWorkspaceHistoryPath(manifest.rootPath, toRootPath, path)
    if (!movedPath) return null
    files[movedPath] = reference
  }
  return { ...manifest, rootPath: toRootPath, mainFilePath, files }
}

export async function pruneGlobalWorkspaceHistory({
  historyDirPath,
  activeWorkspaceDir,
  maxTotalBytes
}: {
  historyDirPath: string
  activeWorkspaceDir: string
  maxTotalBytes: number
}): Promise<void> {
  let entries
  try {
    entries = await readdir(historyDirPath, { withFileTypes: true })
  } catch {
    return
  }
  const workspaces: Array<{ path: string; bytes: number; updatedAt: number }> = []
  for (const entry of entries) {
    if (!entry.isDirectory() || !HISTORY_WORKSPACE_KEY_PATTERN.test(entry.name)) continue
    const path = join(historyDirPath, entry.name)
    workspaces.push({
      path,
      bytes: await calculateDirectoryBytes(path),
      updatedAt: await readHistoryIndexUpdatedAt(join(path, 'index.json'))
    })
  }
  let totalBytes = workspaces.reduce((total, workspace) => total + workspace.bytes, 0)
  for (const workspace of workspaces
    .filter((candidate) => candidate.path !== activeWorkspaceDir)
    .sort((left, right) => left.updatedAt - right.updatedAt)) {
    if (totalBytes <= maxTotalBytes) break
    await rm(workspace.path, { recursive: true, force: true })
    totalBytes -= workspace.bytes
  }
}

export async function removeIncompatibleWorkspaceHistory(
  historyDirPath: string,
  indexVersion: number,
  maxIndexBytes: number
): Promise<void> {
  let entries
  try {
    entries = await readdir(historyDirPath, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || !HISTORY_WORKSPACE_KEY_PATTERN.test(entry.name)) continue
    const workspaceDir = join(historyDirPath, entry.name)
    const indexPath = join(workspaceDir, 'index.json')
    try {
      if ((await stat(indexPath)).size > maxIndexBytes) {
        await rm(workspaceDir, { recursive: true, force: true })
        continue
      }
      const index = JSON.parse(await readFile(indexPath, 'utf8')) as { version?: unknown }
      if (index.version !== indexVersion) {
        await rm(workspaceDir, { recursive: true, force: true })
      }
    } catch {
      await rm(workspaceDir, { recursive: true, force: true })
    }
  }
}

export function normalizeRootPath(rootPath: string): string | null {
  if (typeof rootPath !== 'string' || !rootPath.trim()) return null
  return pathApiFor(rootPath).resolve(rootPath)
}

export function normalizeWorkspaceHistoryPath(rootPath: string | null, path: string): string | null {
  if (!rootPath || typeof path !== 'string' || !path.trim()) return null
  const pathApi = pathApiFor(rootPath)
  const normalizedPath = pathApi.resolve(path)
  const relativePath = pathApi.relative(rootPath, normalizedPath)
  if (
    relativePath === '..' ||
    relativePath.startsWith(`..${pathApi.sep}`) ||
    pathApi.isAbsolute(relativePath)
  ) return null
  return normalizedPath
}

export function moveWorkspaceHistoryPath(
  fromRootPath: string,
  toRootPath: string,
  path: string
): string | null {
  const normalized = normalizeWorkspaceHistoryPath(fromRootPath, path)
  if (!normalized) return null
  const relativePath = pathApiFor(fromRootPath).relative(fromRootPath, normalized)
  return pathApiFor(toRootPath).resolve(toRootPath, relativePath)
}

function pathApiFor(path: string): typeof posix | typeof win32 {
  if (win32.isAbsolute(path) && !posix.isAbsolute(path)) return win32
  if (posix.isAbsolute(path)) return posix
  return process.platform === 'win32' ? win32 : posix
}

export async function writeJsonAtomic(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const temporaryPath = `${path}.tmp`
  await writeFile(temporaryPath, `${JSON.stringify(value)}\n`, 'utf8')
  await rename(temporaryPath, path)
}

function normalizeWorkspaceHistoryManifest(
  value: unknown,
  rootPath: string,
  limits: WorkspaceHistoryRetentionLimits
): StoredWorkspaceHistoryManifest | null {
  if (!value || typeof value !== 'object') return null
  const manifest = value as Partial<StoredWorkspaceHistoryManifest>
  if (
    manifest.version !== HISTORY_SNAPSHOT_VERSION ||
    manifest.rootPath !== rootPath ||
    typeof manifest.mainFilePath !== 'string' ||
    !normalizeWorkspaceHistoryPath(rootPath, manifest.mainFilePath) ||
    !manifest.files ||
    typeof manifest.files !== 'object'
  ) return null
  const entries = Object.entries(manifest.files)
  if (entries.length === 0 || entries.length > limits.maxFilesPerSnapshot) return null
  let totalBytes = 0
  let pathBytes = 0
  const files: StoredWorkspaceHistoryManifest['files'] = {}
  for (const [path, value] of entries) {
    const reference = value as Partial<StoredWorkspaceHistoryObjectReference>
    if (
      !normalizeWorkspaceHistoryPath(rootPath, path) ||
      typeof reference.hash !== 'string' ||
      !HISTORY_OBJECT_HASH_PATTERN.test(reference.hash) ||
      !Number.isInteger(reference.byteLength) ||
      reference.byteLength! < 0
    ) return null
    const currentPathBytes = Buffer.byteLength(path, 'utf8')
    pathBytes += currentPathBytes
    if (pathBytes > WORKSPACE_HISTORY_MAX_PATH_BYTES) return null
    totalBytes += currentPathBytes + reference.byteLength!
    if (totalBytes > limits.maxSnapshotBytes) return null
    files[path] = { hash: reference.hash, byteLength: reference.byteLength! }
  }
  if (!(manifest.mainFilePath in files)) return null
  return {
    version: HISTORY_SNAPSHOT_VERSION,
    rootPath,
    mainFilePath: manifest.mainFilePath,
    files
  }
}

async function writeHistoryObject(path: string, contents: string, byteLength: number): Promise<void> {
  try {
    if ((await stat(path)).size === byteLength) return
  } catch {
    // The content-addressed object is created below.
  }
  await mkdir(dirname(path), { recursive: true })
  const temporaryPath = `${path}.tmp`
  await writeFile(temporaryPath, contents, 'utf8')
  await rename(temporaryPath, path)
}

async function removeUnreferencedHistoryObjects(
  paths: WorkspaceHistoryStoragePaths,
  referencedHashes: ReadonlySet<string>
): Promise<void> {
  try {
    const entries = await readdir(paths.objectsDir, { withFileTypes: true })
    await Promise.all(entries.map((entry) => {
      if (entry.isFile() && referencedHashes.has(entry.name)) return Promise.resolve()
      return rm(join(paths.objectsDir, entry.name), { recursive: true, force: true })
    }))
  } catch {
    // A workspace with no stored objects needs no garbage collection.
  }
}

function selectRetentionCandidates(
  entries: WorkspaceHistoryEntry[],
  maxEntries: number
): WorkspaceHistoryEntry[] {
  if (entries.length <= maxEntries) return entries
  if (maxEntries <= 1) return entries.slice(-1)
  return [entries[0]!, ...entries.slice(-(maxEntries - 1))]
}

function updateLengthDelimitedHash(hash: ReturnType<typeof createHash>, value: string): void {
  hash.update(String(Buffer.byteLength(value, 'utf8')))
  hash.update(':')
  hash.update(value)
  hash.update(';')
}

async function calculateDirectoryBytes(path: string): Promise<number> {
  let total = 0
  let entries
  try {
    entries = await readdir(path, { withFileTypes: true })
  } catch {
    return 0
  }
  for (const entry of entries) {
    const childPath = join(path, entry.name)
    if (entry.isDirectory()) total += await calculateDirectoryBytes(childPath)
    else if (entry.isFile()) total += await stat(childPath).then((value) => value.size).catch(() => 0)
  }
  return total
}

async function readHistoryIndexUpdatedAt(indexPath: string): Promise<number> {
  try {
    const indexStat = await stat(indexPath)
    if (indexStat.size > 4 * 1024 * 1024) return indexStat.mtimeMs
    const parsed = JSON.parse(await readFile(indexPath, 'utf8')) as {
      entries?: Array<{ updatedAt?: unknown }>
    }
    const updatedAt = parsed.entries?.at(-1)?.updatedAt
    return typeof updatedAt === 'number' && Number.isFinite(updatedAt)
      ? updatedAt
      : indexStat.mtimeMs
  } catch {
    return 0
  }
}

function isNodeErrorCode(error: unknown, code: string): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && error.code === code)
}
