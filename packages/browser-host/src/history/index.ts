import { createWorkspaceHistoryFileChanges, type WorkspaceHistoryApi, type WorkspaceHistoryRecordRequest,
  type WorkspaceHistoryVersion } from '@tylina/editor-host/workspace-history'
import { createEvent } from '../events'
import { addCheckpointReference, compactHistory, HISTORY_LIMITS, historyObjects, historySize, prepareHistorySnapshot,
  verifyHistoryFiles, type HistoryIndex, type HistoryLimits, type HistoryManifest } from './model'
import type { HistoryStorage } from './storage'

export function createBrowserHistory(storage: HistoryStorage, options: { now?(): number; limits?: Partial<HistoryLimits> } = {}) {
  const show = createEvent()
  const limits = { ...HISTORY_LIMITS, ...options.limits }
  const now = options.now ?? Date.now
  let pending: Promise<unknown> = Promise.resolve()
  let disposed = false
  const errors = new Map<string, unknown>()
  const serialize = <T>(operation: () => Promise<T>): Promise<T> => {
    if (disposed) return Promise.reject(new Error('Version history is closed'))
    const result = pending.then(operation)
    pending = result.catch(() => undefined)
    return result
  }
  const materialize = async (index: HistoryIndex, manifest: HistoryManifest) => {
    const objects = await storage.readObjects(index.rootPath, [...historyObjects([manifest]).keys()], index.revision)
    return objects ? verifyHistoryFiles(index.rootPath, manifest, objects) : null
  }

  async function record(request: WorkspaceHistoryRecordRequest) {
    const prepared = await prepareHistorySnapshot(request)
    if (!prepared) return null
    const { contentHash, files, objects } = prepared
    request = prepared.request
    for (let attempt = 0; attempt < 8; attempt++) {
      const index = await storage.readIndex(request.rootPath)
      const versions = index?.versions ?? []
      const latest = versions.at(-1)
      const checkpoint = request.mode === 'checkpoint'
      if (latest?.entry.contentHash === contentHash && !checkpoint) return null
      const timestamp = now()
      let nextVersions: HistoryManifest[]
      let entry: HistoryManifest['entry'] | null
      if (latest?.entry.contentHash === contentHash) {
        entry = addCheckpointReference(latest.entry, request)
        nextVersions = [...versions.slice(0, -1), { ...latest, entry }]
      } else {
        const coalesce = Boolean(latest && !latest.entry.checkpoint && !checkpoint && versions.length >= 2 &&
          timestamp >= latest.entry.updatedAt && timestamp - latest.entry.updatedAt <= limits.coalesceMs)
        const previous = versions.at(coalesce ? -2 : -1)
        const previousFiles = previous ? await materialize(index!, previous) : {}
        if (!previousFiles) continue
        const changes = createWorkspaceHistoryFileChanges(previousFiles, request.files)
        if (!changes.length) {
          entry = null
          nextVersions = coalesce ? versions.slice(0, -1) : versions
        } else {
          entry = addCheckpointReference({ id: coalesce ? latest!.entry.id : `${timestamp}-${crypto.randomUUID()}`,
            createdAt: coalesce ? latest!.entry.createdAt : timestamp, updatedAt: timestamp,
            sourceRevision: request.sourceRevision, mainFilePath: request.mainFilePath, contentHash, changes }, request)
          nextVersions = [...(coalesce ? versions.slice(0, -1) : versions), { entry, files }]
        }
      }
      nextVersions = compactHistory(nextVersions, limits)
      const next: HistoryIndex = { rootPath: request.rootPath, revision: crypto.randomUUID(), updatedAt: timestamp,
        byteLength: historySize(nextVersions), versions: nextVersions }
      // Hashing/verification happens before opening an IDB write transaction. A
      // competing tab changes the revision; retry against that committed index.
      if (await storage.commit(index, next, objects, limits)) return entry
    }
    throw new Error('Version history changed in another tab; try again')
  }

  const api: WorkspaceHistoryApi = {
    record(request) {
      // Capture the caller's revision synchronously, before waiting for other records.
      const captured = structuredClone(request)
      return serialize(async () => {
        try { const entry = await record(captured); errors.delete(captured.rootPath); return entry }
        catch (error) { errors.set(captured.rootPath, error); throw error }
      })
    },
    list(rootPath) { return serialize(async () => {
      if (errors.has(rootPath)) throw errors.get(rootPath)
      return (await storage.readIndex(rootPath))?.versions.map((version) => version.entry).reverse() ?? []
    }) },
    read({ rootPath, id }) { return serialize(async (): Promise<WorkspaceHistoryVersion | null> => {
      for (let attempt = 0; attempt < 8; attempt++) {
        const index = await storage.readIndex(rootPath)
        const position = index?.versions.findIndex((version) => version.entry.id === id) ?? -1
        if (!index || position < 0) return null
        const version = index.versions[position]
        const previous = index.versions[position - 1]
        const hashes = [...historyObjects(previous ? [previous, version] : [version]).keys()]
        const objects = await storage.readObjects(rootPath, hashes, index.revision)
        if (!objects) continue
        return { entry: version.entry, files: await verifyHistoryFiles(rootPath, version, objects),
          previousFiles: previous ? await verifyHistoryFiles(rootPath, previous, objects) : null }
      }
      throw new Error('Version history changed in another tab; try again')
    }) },
    onShow: show.subscribe
  }
  return { api, show: show.emit, dispose() { disposed = true; show.clear(); void pending.finally(() => storage.dispose()) } }
}
