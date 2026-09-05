import { createWorkspacePathRelative } from '@tylina/editor-host/workspace-path'
import { normalizeWorkspaceAgentId } from '@tylina/editor-host/workspace-agent'
import {
  WORKSPACE_HISTORY_MAX_FILES_PER_SNAPSHOT, WORKSPACE_HISTORY_MAX_PATH_BYTES,
  WORKSPACE_HISTORY_MAX_SNAPSHOT_BYTES,
  type WorkspaceHistoryEntry, type WorkspaceHistoryRecordRequest
} from '@tylina/editor-host/workspace-history'

export interface HistoryObject { hash: string; byteLength: number }
export interface HistoryManifest { entry: WorkspaceHistoryEntry; files: Record<string, HistoryObject> }
export interface HistoryIndex { rootPath: string; revision: string; updatedAt: number; byteLength: number; versions: HistoryManifest[] }
export interface HistoryLimits { maxEntries: number; maxWorkspaceBytes: number; maxTotalBytes: number; coalesceMs: number }
export const HISTORY_LIMITS: HistoryLimits = {
  maxEntries: 50, maxWorkspaceBytes: 64 * 1024 * 1024, maxTotalBytes: 512 * 1024 * 1024, coalesceMs: 120_000
}
const encoder = new TextEncoder()

export async function prepareHistorySnapshot(input: WorkspaceHistoryRecordRequest) {
  if (!input.rootPath || !input.mainFilePath || !Number.isSafeInteger(input.sourceRevision) || input.sourceRevision < 0 ||
    !input.files || !Object.hasOwn(input.files, input.mainFilePath)) return null
  const entries = Object.entries(input.files).sort(([left], [right]) => left.localeCompare(right, 'en'))
  if (!entries.length || entries.length > WORKSPACE_HISTORY_MAX_FILES_PER_SNAPSHOT) return null
  let pathsSize = 0
  let size = 0
  for (const [path, text] of entries) {
    if (!createWorkspacePathRelative({ rootPath: input.rootPath, path }) || typeof text !== 'string') return null
    const pathSize = encoder.encode(path).length
    pathsSize += pathSize
    size += pathSize + encoder.encode(text).length
    if (pathsSize > WORKSPACE_HISTORY_MAX_PATH_BYTES || size > WORKSPACE_HISTORY_MAX_SNAPSHOT_BYTES) return null
  }
  const request = { ...input, files: Object.fromEntries(entries) }
  if (request.agentEdit && (!normalizeWorkspaceAgentId(request.agentEdit.agentId) ||
    !normalizeWorkspaceAgentId(request.agentEdit.agentSessionId) || !normalizeWorkspaceAgentId(request.agentEdit.toolCallId) ||
    !Object.hasOwn(request.files, request.agentEdit.filePath))) return null
  const files: Record<string, HistoryObject> = Object.create(null)
  const objects = new Map<string, string>()
  for (const [path, text] of entries) {
    const bytes = encoder.encode(text)
    const hash = await hashBytes(bytes)
    files[path] = { hash, byteLength: bytes.length }
    objects.set(hash, text)
  }
  // Paths and text own identity; main-file switches and other view state do not.
  const contentHash = await hashBytes(encoder.encode(JSON.stringify(Object.entries(files).map(([path, value]) =>
    [createWorkspacePathRelative({ rootPath: request.rootPath, path }), value.hash]))))
  return { request, files, objects, contentHash }
}

export async function verifyHistoryFiles(rootPath: string, manifest: HistoryManifest, objects: Map<string, string>) {
  const files: Record<string, string> = Object.create(null)
  let total = 0
  const entries = Object.entries(manifest.files)
  if (entries.length > WORKSPACE_HISTORY_MAX_FILES_PER_SNAPSHOT) throw new Error('Version history has too many files')
  for (const [path, reference] of entries) {
    if (!createWorkspacePathRelative({ rootPath, path })) throw new Error('Version history contains an invalid path')
    const text = objects.get(reference.hash)
    if (text === undefined) throw new Error('Version history is missing a source file')
    const bytes = encoder.encode(text)
    total += bytes.length + encoder.encode(path).length
    if (total > WORKSPACE_HISTORY_MAX_SNAPSHOT_BYTES || bytes.length !== reference.byteLength || await hashBytes(bytes) !== reference.hash) {
      throw new Error('Version history failed its integrity check')
    }
    files[path] = text
  }
  return files
}

export function historyObjects(versions: HistoryManifest[]) {
  const objects = new Map<string, HistoryObject>()
  for (const version of versions) for (const object of Object.values(version.files)) objects.set(object.hash, object)
  return objects
}

export function historySize(versions: HistoryManifest[]) {
  return encoder.encode(JSON.stringify(versions)).length + [...historyObjects(versions).values()]
    .reduce((total, object) => total + object.byteLength, 0)
}

export function compactHistory(versions: HistoryManifest[], limits: HistoryLimits) {
  const result = [...versions]
  while (result.length > 2 && (result.length > limits.maxEntries || historySize(result) > limits.maxWorkspaceBytes)) result.splice(1, 1)
  if (historySize(result) > limits.maxWorkspaceBytes && result.length > 1) result.shift()
  return result
}

export function addCheckpointReference(entry: WorkspaceHistoryEntry, request: WorkspaceHistoryRecordRequest): WorkspaceHistoryEntry {
  if (request.mode !== 'checkpoint') return entry
  const reference = request.agentEdit
  const current = entry.agentEdits ?? []
  return { ...entry, checkpoint: true, ...(reference && entry.changes.some((change) => change.path === reference.filePath)
    ? { agentEdits: [...current.filter((item) => item.agentId !== reference.agentId ||
      item.agentSessionId !== reference.agentSessionId || item.toolCallId !== reference.toolCallId), reference].slice(-32) } : {}) }
}

async function hashBytes(bytes: Uint8Array<ArrayBuffer>) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return [...hash].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}
