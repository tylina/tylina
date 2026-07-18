import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

import {
  createWorkspaceHistoryFileChanges,
  type WorkspaceHistoryEntry,
  type WorkspaceHistoryRecordRequest,
  type WorkspaceHistoryVersion
} from '../../shared/workspace-history'

const HISTORY_INDEX_VERSION = 1
const HISTORY_SNAPSHOT_VERSION = 1
const HISTORY_COALESCE_WINDOW_MS = 2 * 60 * 1000
const HISTORY_ID_PATTERN = /^\d+-[a-f0-9]{12}$/u
const HISTORY_CONTENT_HASH_PATTERN = /^[a-f0-9]{64}$/u

interface WorkspaceHistoryIndex {
  version: typeof HISTORY_INDEX_VERSION
  rootPath: string
  entries: WorkspaceHistoryEntry[]
}

interface StoredWorkspaceHistorySnapshot {
  version: typeof HISTORY_SNAPSHOT_VERSION
  rootPath: string
  mainFilePath: string
  files: Record<string, string>
}

export interface WorkspaceHistoryService {
  record(request: WorkspaceHistoryRecordRequest): Promise<WorkspaceHistoryEntry | null>
  list(rootPath: string): Promise<WorkspaceHistoryEntry[]>
  read(rootPath: string, id: string): Promise<WorkspaceHistoryVersion | null>
  deleteWorkspace(rootPath: string): Promise<void>
  moveWorkspace(fromRootPath: string, toRootPath: string): Promise<void>
}

export function createWorkspaceHistoryService({
  historyDirPath,
  now = Date.now
}: {
  historyDirPath: string
  now?: () => number
}): WorkspaceHistoryService {
  let pending: Promise<unknown> = Promise.resolve()
  const serialize = <Result>(operation: () => Promise<Result>): Promise<Result> => {
    const result = pending.then(operation, operation)
    pending = result.catch(() => undefined)
    return result
  }

  return {
    record(request) {
      return serialize(async () => {
        const snapshot = normalizeWorkspaceHistorySnapshot(request)
        if (!snapshot) return null
        const paths = createWorkspaceHistoryStoragePaths(historyDirPath, snapshot.rootPath)
        const index = await readWorkspaceHistoryIndex(paths.indexPath, snapshot.rootPath)
        const contentHash = createWorkspaceHistoryContentHash(snapshot)
        const latest = index.entries.at(-1)
        if (latest?.contentHash === contentHash) return null

        const timestamp = now()
        const coalesceLatest = Boolean(
          latest &&
          index.entries.length >= 2 &&
          timestamp >= latest.updatedAt &&
          timestamp - latest.updatedAt <= HISTORY_COALESCE_WINDOW_MS
        )
        const previousIndex = coalesceLatest
          ? index.entries.length - 2
          : index.entries.length - 1
        const previousEntry = previousIndex >= 0 ? index.entries[previousIndex] : null
        const previousSnapshot = previousEntry
          ? await readStoredWorkspaceHistorySnapshot(
              paths.snapshotPath(previousEntry.id),
              snapshot.rootPath
            )
          : null
        const changes = createWorkspaceHistoryFileChanges(
          previousSnapshot?.files ?? {},
          snapshot.files
        )
        if (changes.length === 0) {
          const nextEntries = coalesceLatest
            ? index.entries.slice(0, -1)
            : index.entries.map((entry, entryIndex) =>
                entryIndex === index.entries.length - 1
                  ? { ...entry, contentHash }
                  : entry
              )
          if (coalesceLatest && latest) {
            await rm(paths.snapshotPath(latest.id), { force: true })
            const precedingEntry = nextEntries.at(-1)
            if (precedingEntry) {
              nextEntries[nextEntries.length - 1] = { ...precedingEntry, contentHash }
            }
          }
          await writeJsonAtomic(paths.indexPath, {
            version: HISTORY_INDEX_VERSION,
            rootPath: snapshot.rootPath,
            entries: nextEntries
          } satisfies WorkspaceHistoryIndex)
          return null
        }
        const id = coalesceLatest
          ? latest!.id
          : `${timestamp}-${contentHash.slice(0, 12)}`
        const entry: WorkspaceHistoryEntry = {
          id,
          createdAt: coalesceLatest ? latest!.createdAt : timestamp,
          updatedAt: timestamp,
          sourceRevision: snapshot.sourceRevision,
          mainFilePath: snapshot.mainFilePath,
          contentHash,
          changes
        }
        const nextEntries = coalesceLatest
          ? [...index.entries.slice(0, -1), entry]
          : [...index.entries, entry]

        await writeJsonAtomic(paths.snapshotPath(id), {
          version: HISTORY_SNAPSHOT_VERSION,
          rootPath: snapshot.rootPath,
          mainFilePath: snapshot.mainFilePath,
          files: snapshot.files
        } satisfies StoredWorkspaceHistorySnapshot)
        await writeJsonAtomic(paths.indexPath, {
          version: HISTORY_INDEX_VERSION,
          rootPath: snapshot.rootPath,
          entries: nextEntries
        } satisfies WorkspaceHistoryIndex)
        return entry
      })
    },

    list(rootPath) {
      return serialize(async () => {
        const normalizedRootPath = normalizeRootPath(rootPath)
        if (!normalizedRootPath) return []
        const paths = createWorkspaceHistoryStoragePaths(historyDirPath, normalizedRootPath)
        const index = await readWorkspaceHistoryIndex(paths.indexPath, normalizedRootPath)
        return [...index.entries].reverse()
      })
    },

    read(rootPath, id) {
      return serialize(async () => {
        const normalizedRootPath = normalizeRootPath(rootPath)
        if (!normalizedRootPath || !HISTORY_ID_PATTERN.test(id)) return null
        const paths = createWorkspaceHistoryStoragePaths(historyDirPath, normalizedRootPath)
        const index = await readWorkspaceHistoryIndex(paths.indexPath, normalizedRootPath)
        const entryIndex = index.entries.findIndex((entry) => entry.id === id)
        if (entryIndex < 0) return null
        const snapshot = await readStoredWorkspaceHistorySnapshot(
          paths.snapshotPath(id),
          normalizedRootPath
        )
        if (!snapshot || snapshot.rootPath !== normalizedRootPath) return null
        const previousEntry = entryIndex > 0 ? index.entries[entryIndex - 1] : null
        const previousSnapshot = previousEntry
          ? await readStoredWorkspaceHistorySnapshot(
              paths.snapshotPath(previousEntry.id),
              normalizedRootPath
            )
          : null
        return {
          entry: index.entries[entryIndex],
          files: snapshot.files,
          previousFiles: previousSnapshot?.files ?? null
        }
      })
    },

    deleteWorkspace(rootPath) {
      return serialize(async () => {
        const normalizedRootPath = normalizeRootPath(rootPath)
        if (!normalizedRootPath) return
        await rm(
          createWorkspaceHistoryStoragePaths(historyDirPath, normalizedRootPath).workspaceDir,
          { recursive: true, force: true }
        )
      })
    },

    moveWorkspace(fromRootPath, toRootPath) {
      return serialize(async () => {
        const fromRoot = normalizeRootPath(fromRootPath)
        const toRoot = normalizeRootPath(toRootPath)
        if (!fromRoot || !toRoot || fromRoot === toRoot) return

        const fromPaths = createWorkspaceHistoryStoragePaths(historyDirPath, fromRoot)
        const index = await readWorkspaceHistoryIndex(fromPaths.indexPath, fromRoot)
        if (index.entries.length === 0) return

        const movedSnapshots: Array<{
          entry: WorkspaceHistoryEntry
          snapshot: StoredWorkspaceHistorySnapshot
        }> = []
        for (const entry of index.entries) {
          const snapshot = await readStoredWorkspaceHistorySnapshot(
            fromPaths.snapshotPath(entry.id),
            fromRoot
          )
          if (!snapshot) return
          const movedSnapshot = moveStoredWorkspaceHistorySnapshot(snapshot, toRoot)
          const movedEntry = moveWorkspaceHistoryEntry(entry, fromRoot, toRoot)
          if (!movedSnapshot || !movedEntry) return
          movedSnapshots.push({ entry: movedEntry, snapshot: movedSnapshot })
        }

        const toPaths = createWorkspaceHistoryStoragePaths(historyDirPath, toRoot)
        await rm(toPaths.workspaceDir, { recursive: true, force: true })
        for (const moved of movedSnapshots) {
          await writeJsonAtomic(toPaths.snapshotPath(moved.entry.id), moved.snapshot)
        }
        await writeJsonAtomic(toPaths.indexPath, {
          version: HISTORY_INDEX_VERSION,
          rootPath: toRoot,
          entries: movedSnapshots.map(({ entry }) => entry)
        } satisfies WorkspaceHistoryIndex)
        await rm(fromPaths.workspaceDir, { recursive: true, force: true })
      })
    }
  }
}

function normalizeWorkspaceHistorySnapshot(
  request: WorkspaceHistoryRecordRequest
): (WorkspaceHistoryRecordRequest & { rootPath: string; mainFilePath: string }) | null {
  const rootPath = normalizeRootPath(request.rootPath)
  const mainFilePath = normalizeWorkspaceHistoryPath(rootPath, request.mainFilePath)
  if (
    !rootPath ||
    !mainFilePath ||
    !Number.isInteger(request.sourceRevision) ||
    request.sourceRevision < 0 ||
    !request.files ||
    typeof request.files !== 'object'
  ) {
    return null
  }

  const files: Record<string, string> = {}
  for (const [path, contents] of Object.entries(request.files).sort(([left], [right]) =>
    left.localeCompare(right, 'en')
  )) {
    const normalizedPath = normalizeWorkspaceHistoryPath(rootPath, path)
    if (!normalizedPath || typeof contents !== 'string') return null
    files[normalizedPath] = contents
  }
  if (!(mainFilePath in files)) return null

  return { rootPath, mainFilePath, sourceRevision: request.sourceRevision, files }
}

function normalizeRootPath(rootPath: string): string | null {
  return typeof rootPath === 'string' && rootPath.trim() ? resolve(rootPath) : null
}

function normalizeWorkspaceHistoryPath(rootPath: string | null, path: string): string | null {
  if (!rootPath || typeof path !== 'string' || !path.trim()) return null
  const normalizedPath = resolve(path)
  const relativePath = relative(rootPath, normalizedPath)
  if (
    relativePath === '..' ||
    relativePath.startsWith(`..${sep}`) ||
    isAbsolute(relativePath)
  ) return null
  return normalizedPath
}

function createWorkspaceHistoryContentHash(snapshot: WorkspaceHistoryRecordRequest): string {
  const relativeFiles = Object.entries(snapshot.files).map(([path, contents]) => [
    relative(snapshot.rootPath, path),
    contents
  ]).sort(([left], [right]) => left.localeCompare(right, 'en'))
  return createHash('sha256')
    .update(JSON.stringify(relativeFiles))
    .digest('hex')
}

function createWorkspaceHistoryStoragePaths(historyDirPath: string, rootPath: string): {
  workspaceDir: string
  indexPath: string
  snapshotPath(id: string): string
} {
  const workspaceKey = createHash('sha256').update(rootPath).digest('hex')
  const workspaceDir = join(historyDirPath, workspaceKey)
  return {
    workspaceDir,
    indexPath: join(workspaceDir, 'index.json'),
    snapshotPath: (id) => join(workspaceDir, 'snapshots', `${id}.json`)
  }
}

async function readWorkspaceHistoryIndex(
  indexPath: string,
  rootPath: string
): Promise<WorkspaceHistoryIndex> {
  try {
    const parsed = JSON.parse(await readFile(indexPath, 'utf8')) as Partial<WorkspaceHistoryIndex>
    if (
      parsed.version !== HISTORY_INDEX_VERSION ||
      parsed.rootPath !== rootPath ||
      !Array.isArray(parsed.entries)
    ) {
      return createEmptyWorkspaceHistoryIndex(rootPath)
    }
    if (!parsed.entries.every((entry) => isWorkspaceHistoryEntry(entry, rootPath))) {
      return createEmptyWorkspaceHistoryIndex(rootPath)
    }
    const entries = parsed.entries.filter((entry) => entry.changes.length > 0)
    if (entries.length !== parsed.entries.length) {
      const removedEntries = parsed.entries.filter((entry) => entry.changes.length === 0)
      await Promise.all(removedEntries.map((entry) =>
        rm(join(dirname(indexPath), 'snapshots', `${entry.id}.json`), { force: true })
      ))
      await writeJsonAtomic(indexPath, {
        version: HISTORY_INDEX_VERSION,
        rootPath,
        entries
      } satisfies WorkspaceHistoryIndex)
    }
    return { version: HISTORY_INDEX_VERSION, rootPath, entries }
  } catch {
    return createEmptyWorkspaceHistoryIndex(rootPath)
  }
}

async function readStoredWorkspaceHistorySnapshot(
  snapshotPath: string,
  expectedRootPath: string
): Promise<StoredWorkspaceHistorySnapshot | null> {
  try {
    const parsed = JSON.parse(
      await readFile(snapshotPath, 'utf8')
    ) as Partial<StoredWorkspaceHistorySnapshot>
    if (
      parsed.version !== HISTORY_SNAPSHOT_VERSION ||
      parsed.rootPath !== expectedRootPath ||
      !normalizeWorkspaceHistoryPath(expectedRootPath, parsed.mainFilePath ?? '') ||
      !parsed.files ||
      typeof parsed.files !== 'object' ||
      Object.entries(parsed.files).some(([path, contents]) =>
        !normalizeWorkspaceHistoryPath(expectedRootPath, path) || typeof contents !== 'string'
      ) ||
      typeof parsed.mainFilePath !== 'string' ||
      typeof parsed.files[parsed.mainFilePath] !== 'string'
    ) {
      return null
    }
    return parsed as StoredWorkspaceHistorySnapshot
  } catch {
    return null
  }
}

function isWorkspaceHistoryEntry(
  value: unknown,
  rootPath: string
): value is WorkspaceHistoryEntry {
  if (!value || typeof value !== 'object') return false
  const entry = value as Partial<WorkspaceHistoryEntry>
  return (
    typeof entry.id === 'string' &&
    HISTORY_ID_PATTERN.test(entry.id) &&
    Number.isFinite(entry.createdAt) &&
    Number.isFinite(entry.updatedAt) &&
    entry.updatedAt! >= entry.createdAt! &&
    Number.isInteger(entry.sourceRevision) && entry.sourceRevision! >= 0 &&
    typeof entry.mainFilePath === 'string' &&
    Boolean(normalizeWorkspaceHistoryPath(rootPath, entry.mainFilePath)) &&
    typeof entry.contentHash === 'string' &&
    HISTORY_CONTENT_HASH_PATTERN.test(entry.contentHash) &&
    Array.isArray(entry.changes) &&
    entry.changes.every((change) => isWorkspaceHistoryFileChange(change, rootPath))
  )
}

function isWorkspaceHistoryFileChange(value: unknown, rootPath: string): boolean {
  if (!value || typeof value !== 'object') return false
  const change = value as Partial<WorkspaceHistoryEntry['changes'][number]>
  return (
    typeof change.path === 'string' &&
    Boolean(normalizeWorkspaceHistoryPath(rootPath, change.path)) &&
    (change.kind === 'added' || change.kind === 'modified' || change.kind === 'deleted') &&
    Number.isInteger(change.addedLines) && change.addedLines! >= 0 &&
    Number.isInteger(change.removedLines) && change.removedLines! >= 0
  )
}

function moveStoredWorkspaceHistorySnapshot(
  snapshot: StoredWorkspaceHistorySnapshot,
  toRootPath: string
): StoredWorkspaceHistorySnapshot | null {
  const mainFilePath = moveWorkspaceHistoryPath(
    snapshot.rootPath,
    toRootPath,
    snapshot.mainFilePath
  )
  if (!mainFilePath) return null
  const files: Record<string, string> = {}
  for (const [path, contents] of Object.entries(snapshot.files)) {
    const movedPath = moveWorkspaceHistoryPath(snapshot.rootPath, toRootPath, path)
    if (!movedPath) return null
    files[movedPath] = contents
  }
  return {
    version: HISTORY_SNAPSHOT_VERSION,
    rootPath: toRootPath,
    mainFilePath,
    files
  }
}

function moveWorkspaceHistoryEntry(
  entry: WorkspaceHistoryEntry,
  fromRootPath: string,
  toRootPath: string
): WorkspaceHistoryEntry | null {
  const mainFilePath = moveWorkspaceHistoryPath(
    fromRootPath,
    toRootPath,
    entry.mainFilePath
  )
  if (!mainFilePath) return null
  const changes = entry.changes.map((change) => {
    const path = moveWorkspaceHistoryPath(fromRootPath, toRootPath, change.path)
    return path ? { ...change, path } : null
  })
  if (changes.some((change) => change === null)) return null
  return {
    ...entry,
    mainFilePath,
    changes: changes as WorkspaceHistoryEntry['changes']
  }
}

function moveWorkspaceHistoryPath(
  fromRootPath: string,
  toRootPath: string,
  path: string
): string | null {
  const normalized = normalizeWorkspaceHistoryPath(fromRootPath, path)
  if (!normalized) return null
  return resolve(toRootPath, relative(fromRootPath, normalized))
}

function createEmptyWorkspaceHistoryIndex(rootPath: string): WorkspaceHistoryIndex {
  return { version: HISTORY_INDEX_VERSION, rootPath, entries: [] }
}

async function writeJsonAtomic(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const temporaryPath = `${path}.tmp`
  await writeFile(temporaryPath, `${JSON.stringify(value)}\n`, 'utf8')
  await rename(temporaryPath, path)
}
