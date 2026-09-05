import { readFile, rm, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import {
  createWorkspaceHistoryFileChanges,
  type WorkspaceHistoryAgentEditReference,
  type WorkspaceHistoryEntry,
  type WorkspaceHistoryRecordRequest,
  type WorkspaceHistoryVersion
} from '@tylina/editor-host/workspace-history'
import { createWorkspacePathKey } from '@tylina/editor-host/workspace-path'
import {
  compactWorkspaceHistory,
  copyWorkspaceHistoryObjects,
  createWorkspaceHistoryContentHash,
  createWorkspaceHistoryStoragePaths,
  DEFAULT_WORKSPACE_HISTORY_RETENTION,
  moveWorkspaceHistoryManifest,
  moveWorkspaceHistoryPath,
  normalizeRootPath,
  normalizeWorkspaceHistoryAgentEditReference,
  normalizeWorkspaceHistoryPath,
  normalizeWorkspaceHistorySnapshot,
  pruneGlobalWorkspaceHistory,
  removeIncompatibleWorkspaceHistory,
  readWorkspaceHistoryManifest,
  readWorkspaceHistorySnapshot,
  writeJsonAtomic,
  writeWorkspaceHistorySnapshot,
  type WorkspaceHistoryRetentionLimits,
  type WorkspaceHistoryStoragePaths
} from './storage'

const HISTORY_INDEX_VERSION = 2
const HISTORY_COALESCE_WINDOW_MS = 2 * 60 * 1000
const GLOBAL_HISTORY_PRUNE_INTERVAL_MS = 10 * 60 * 1000
const HISTORY_INDEX_FILE_LIMIT_BYTES = 4 * 1024 * 1024
const HISTORY_ID_PATTERN = /^\d+-[a-f0-9]{12}$/u
const HISTORY_CONTENT_HASH_PATTERN = /^[a-f0-9]{64}$/u
const MAX_AGENT_EDITS_PER_ENTRY = 32

interface WorkspaceHistoryIndex {
  version: typeof HISTORY_INDEX_VERSION
  rootPath: string
  entries: WorkspaceHistoryEntry[]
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
  now = Date.now,
  retention
}: {
  historyDirPath: string
  now?: () => number
  retention?: Partial<WorkspaceHistoryRetentionLimits>
}): WorkspaceHistoryService {
  const limits = { ...DEFAULT_WORKSPACE_HISTORY_RETENTION, ...retention }
  let pending: Promise<unknown> = removeIncompatibleWorkspaceHistory(
    historyDirPath,
    HISTORY_INDEX_VERSION,
    HISTORY_INDEX_FILE_LIMIT_BYTES
  ).catch(() => undefined)
  let lastGlobalPruneAt = Number.NEGATIVE_INFINITY
  let lastGlobalPruneWorkspaceDir = ''
  const serialize = <Result>(operation: () => Promise<Result>): Promise<Result> => {
    const result = pending.then(operation, operation)
    pending = result.catch(() => undefined)
    return result
  }

  return {
    record(request) {
      return serialize(async () => {
        const snapshot = normalizeWorkspaceHistorySnapshot(request, limits)
        if (!snapshot) return null
        const paths = createWorkspaceHistoryStoragePaths(historyDirPath, snapshot.rootPath)
        const index = await readWorkspaceHistoryIndex(paths.indexPath, snapshot.rootPath)
        const contentHash = createWorkspaceHistoryContentHash(snapshot)
        const latest = index.entries.at(-1)
        const isCheckpoint = snapshot.mode === 'checkpoint'
        if (latest?.contentHash === contentHash) {
          if (!isCheckpoint) return null
          const checkpointEntry = appendWorkspaceHistoryAgentEdit(
            { ...latest, checkpoint: true as const },
            snapshot.agentEdit
          )
          if (
            latest.checkpoint &&
            checkpointEntry.agentEdits === latest.agentEdits
          ) {
            return latest
          }
          await writeJsonAtomic(paths.indexPath, {
            version: HISTORY_INDEX_VERSION,
            rootPath: snapshot.rootPath,
            entries: [...index.entries.slice(0, -1), checkpointEntry]
          } satisfies WorkspaceHistoryIndex)
          return checkpointEntry
        }

        const timestamp = now()
        const coalesceLatest = Boolean(
          !isCheckpoint &&
          latest &&
          !latest.checkpoint &&
          index.entries.length >= 2 &&
          timestamp >= latest.updatedAt &&
          timestamp - latest.updatedAt <= HISTORY_COALESCE_WINDOW_MS
        )
        const previousIndex = coalesceLatest
          ? index.entries.length - 2
          : index.entries.length - 1
        const previousEntry = previousIndex >= 0 ? index.entries[previousIndex] : null
        const previousSnapshot = previousEntry
          ? await readWorkspaceHistorySnapshot(paths, previousEntry.id, snapshot.rootPath, limits)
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
          const compactedEntries = await compactWorkspaceHistory({
            paths,
            rootPath: snapshot.rootPath,
            entries: nextEntries,
            limits
          })
          await writeJsonAtomic(paths.indexPath, {
            version: HISTORY_INDEX_VERSION,
            rootPath: snapshot.rootPath,
            entries: compactedEntries
          } satisfies WorkspaceHistoryIndex)
          await pruneGlobalHistoryIfNeeded(paths, timestamp)
          return null
        }
        const id = coalesceLatest
          ? latest!.id
          : `${timestamp}-${contentHash.slice(0, 12)}`
        const entry = appendWorkspaceHistoryAgentEdit({
          id,
          createdAt: coalesceLatest ? latest!.createdAt : timestamp,
          updatedAt: timestamp,
          sourceRevision: snapshot.sourceRevision,
          mainFilePath: snapshot.mainFilePath,
          contentHash,
          changes,
          ...(isCheckpoint ? { checkpoint: true as const } : {})
        }, isCheckpoint ? snapshot.agentEdit : undefined)
        const nextEntries = coalesceLatest
          ? [...index.entries.slice(0, -1), entry]
          : [...index.entries, entry]

        await writeWorkspaceHistorySnapshot(paths, id, {
          rootPath: snapshot.rootPath,
          mainFilePath: snapshot.mainFilePath,
          files: snapshot.files
        })
        const compactedEntries = await compactWorkspaceHistory({
          paths,
          rootPath: snapshot.rootPath,
          entries: nextEntries,
          limits
        })
        await writeJsonAtomic(paths.indexPath, {
          version: HISTORY_INDEX_VERSION,
          rootPath: snapshot.rootPath,
          entries: compactedEntries
        } satisfies WorkspaceHistoryIndex)
        await pruneGlobalHistoryIfNeeded(paths, timestamp)
        return entry
      })
    },

    list(rootPath) {
      return serialize(async () => {
        const normalizedRootPath = normalizeRootPath(rootPath)
        if (!normalizedRootPath) return []
        const paths = createWorkspaceHistoryStoragePaths(historyDirPath, normalizedRootPath)
        const index = await readWorkspaceHistoryIndex(paths.indexPath, normalizedRootPath)
        const entries = await compactAndPersistWorkspaceHistory(paths, index.entries, normalizedRootPath)
        return [...entries].reverse()
      })
    },

    read(rootPath, id) {
      return serialize(async () => {
        const normalizedRootPath = normalizeRootPath(rootPath)
        if (!normalizedRootPath || !HISTORY_ID_PATTERN.test(id)) return null
        const paths = createWorkspaceHistoryStoragePaths(historyDirPath, normalizedRootPath)
        const index = await readWorkspaceHistoryIndex(paths.indexPath, normalizedRootPath)
        const entries = await compactAndPersistWorkspaceHistory(paths, index.entries, normalizedRootPath)
        const entryIndex = entries.findIndex((entry) => entry.id === id)
        if (entryIndex < 0) return null
        const snapshot = await readWorkspaceHistorySnapshot(paths, id, normalizedRootPath, limits)
        if (!snapshot || snapshot.rootPath !== normalizedRootPath) return null
        const previousEntry = entryIndex > 0 ? entries[entryIndex - 1] : null
        const previousSnapshot = previousEntry
          ? await readWorkspaceHistorySnapshot(
              paths,
              previousEntry.id,
              normalizedRootPath,
              limits
            )
          : null
        return {
          entry: entries[entryIndex],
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
        const entries = await compactAndPersistWorkspaceHistory(fromPaths, index.entries, fromRoot)
        if (entries.length === 0) return

        const toPaths = createWorkspaceHistoryStoragePaths(historyDirPath, toRoot)
        await rm(toPaths.workspaceDir, { recursive: true, force: true })
        await copyWorkspaceHistoryObjects(fromPaths, toPaths)
        const movedEntries: WorkspaceHistoryEntry[] = []
        for (const entry of entries) {
          const manifest = await readWorkspaceHistoryManifest(fromPaths, entry.id, fromRoot, limits)
          if (!manifest) return
          const movedSnapshot = moveWorkspaceHistoryManifest(manifest, toRoot)
          const movedEntry = moveWorkspaceHistoryEntry(entry, fromRoot, toRoot)
          if (!movedSnapshot || !movedEntry) return
          await writeJsonAtomic(toPaths.snapshotPath(movedEntry.id), movedSnapshot)
          movedEntries.push(movedEntry)
        }
        await writeJsonAtomic(toPaths.indexPath, {
          version: HISTORY_INDEX_VERSION,
          rootPath: toRoot,
          entries: movedEntries
        } satisfies WorkspaceHistoryIndex)
        await rm(fromPaths.workspaceDir, { recursive: true, force: true })
        await pruneGlobalHistoryIfNeeded(toPaths, now())
      })
    }
  }

  async function compactAndPersistWorkspaceHistory(
    paths: WorkspaceHistoryStoragePaths,
    entries: WorkspaceHistoryEntry[],
    rootPath: string
  ): Promise<WorkspaceHistoryEntry[]> {
    const compactedEntries = await compactWorkspaceHistory({ paths, rootPath, entries, limits })
    if (
      compactedEntries.length !== entries.length ||
      compactedEntries.some((entry, index) => entry.id !== entries[index]?.id)
    ) {
      await writeJsonAtomic(paths.indexPath, {
        version: HISTORY_INDEX_VERSION,
        rootPath,
        entries: compactedEntries
      } satisfies WorkspaceHistoryIndex)
    }
    return compactedEntries
  }

  async function pruneGlobalHistoryIfNeeded(
    activePaths: WorkspaceHistoryStoragePaths,
    timestamp: number
  ): Promise<void> {
    if (
      activePaths.workspaceDir === lastGlobalPruneWorkspaceDir &&
      timestamp - lastGlobalPruneAt < GLOBAL_HISTORY_PRUNE_INTERVAL_MS
    ) return
    lastGlobalPruneAt = timestamp
    lastGlobalPruneWorkspaceDir = activePaths.workspaceDir
    await pruneGlobalWorkspaceHistory({
      historyDirPath,
      activeWorkspaceDir: activePaths.workspaceDir,
      maxTotalBytes: limits.maxTotalBytes
    })
  }
}

async function readWorkspaceHistoryIndex(
  indexPath: string,
  rootPath: string
): Promise<WorkspaceHistoryIndex> {
  try {
    const indexStat = await stat(indexPath)
    if (indexStat.size > HISTORY_INDEX_FILE_LIMIT_BYTES) {
      await rm(dirname(indexPath), { recursive: true, force: true })
      return createEmptyWorkspaceHistoryIndex(rootPath)
    }
    const parsed = JSON.parse(await readFile(indexPath, 'utf8')) as Partial<WorkspaceHistoryIndex>
    if (
      parsed.version !== HISTORY_INDEX_VERSION ||
      parsed.rootPath !== rootPath ||
      !Array.isArray(parsed.entries)
    ) {
      await rm(dirname(indexPath), { recursive: true, force: true })
      return createEmptyWorkspaceHistoryIndex(rootPath)
    }
    if (!parsed.entries.every((entry) => isWorkspaceHistoryEntry(entry, rootPath))) {
      await rm(dirname(indexPath), { recursive: true, force: true })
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

function isWorkspaceHistoryEntry(
  value: unknown,
  rootPath: string
): value is WorkspaceHistoryEntry {
  if (!value || typeof value !== 'object') return false
  const entry = value as Partial<WorkspaceHistoryEntry>
  if (
    typeof entry.id !== 'string' ||
    !HISTORY_ID_PATTERN.test(entry.id) ||
    !Number.isFinite(entry.createdAt) ||
    !Number.isFinite(entry.updatedAt) ||
    entry.updatedAt! < entry.createdAt! ||
    !Number.isInteger(entry.sourceRevision) ||
    entry.sourceRevision! < 0 ||
    typeof entry.mainFilePath !== 'string' ||
    !normalizeWorkspaceHistoryPath(rootPath, entry.mainFilePath) ||
    typeof entry.contentHash !== 'string' ||
    !HISTORY_CONTENT_HASH_PATTERN.test(entry.contentHash) ||
    (entry.checkpoint !== undefined && entry.checkpoint !== true) ||
    !Array.isArray(entry.changes) ||
    !entry.changes.every(
      (change) => isWorkspaceHistoryFileChange(change, rootPath)
    )
  ) {
    return false
  }
  if (entry.agentEdits === undefined) return true
  const changes = entry.changes
  return (
    Array.isArray(entry.agentEdits) &&
    entry.agentEdits.length <= MAX_AGENT_EDITS_PER_ENTRY &&
    entry.agentEdits.every((reference) =>
      isWorkspaceHistoryAgentEditReference(reference, rootPath) &&
      changes.some(
        (change) =>
          createWorkspacePathKey(change.path) ===
          createWorkspacePathKey(reference.filePath)
      )
    )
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

function isWorkspaceHistoryAgentEditReference(
  value: unknown,
  rootPath: string
): value is WorkspaceHistoryAgentEditReference {
  return normalizeWorkspaceHistoryAgentEditReference(value, rootPath) !== null
}

function appendWorkspaceHistoryAgentEdit(
  entry: WorkspaceHistoryEntry,
  reference: WorkspaceHistoryAgentEditReference | undefined
): WorkspaceHistoryEntry {
  if (
    !reference ||
    !entry.changes.some(
      (change) =>
        createWorkspacePathKey(change.path) ===
        createWorkspacePathKey(reference.filePath)
    )
  ) {
    return entry
  }
  const current = entry.agentEdits ?? []
  if (
    current.some(
      (candidate) =>
        candidate.agentId === reference.agentId &&
        candidate.agentSessionId === reference.agentSessionId &&
        candidate.toolCallId === reference.toolCallId
    )
  ) {
    return entry
  }
  return {
    ...entry,
    agentEdits: [...current, reference].slice(-MAX_AGENT_EDITS_PER_ENTRY)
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
  const agentEdits = entry.agentEdits?.map((reference) => {
    const filePath = moveWorkspaceHistoryPath(
      fromRootPath,
      toRootPath,
      reference.filePath
    )
    return filePath ? { ...reference, filePath } : null
  })
  if (
    changes.some((change) => change === null) ||
    agentEdits?.some((reference) => reference === null)
  ) {
    return null
  }
  return {
    ...entry,
    mainFilePath,
    changes: changes as WorkspaceHistoryEntry['changes'],
    ...(agentEdits
      ? { agentEdits: agentEdits as WorkspaceHistoryAgentEditReference[] }
      : {})
  }
}

function createEmptyWorkspaceHistoryIndex(rootPath: string): WorkspaceHistoryIndex {
  return { version: HISTORY_INDEX_VERSION, rootPath, entries: [] }
}
