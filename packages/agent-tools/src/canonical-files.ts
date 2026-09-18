import { sha256 } from './crypto'
import { MAX_WORKSPACE_TEXT_CODE_UNITS, type WorkspaceFileTools } from './files'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { createWorkspacePathChild, createWorkspacePathParent, createWorkspacePathRelative } from '@tylina/editor-host/workspace-path'
import { isCanonicalVirtualWorkspaceRelativePath } from '@tylina/editor-host/virtual-workspace-path'
import { decodeBase64, encodeBase64 } from '@tylina/editor-host/base64'
import { normalizeSourceFileLineEndings } from '@tylina/editor-host/source-line-endings'
import type { WorkspaceResource } from '@tylina/document-intelligence'

export interface CanonicalFileChange {
  path: string
  contents: string | null
  resource?: WorkspaceResource
}
export interface CanonicalFileOwner {
  /** Stable for this open workspace lifetime, including away-and-back switches to the same root. */
  identity(): unknown
  /** Monotonic revision of all canonical source and resource state. */
  sourceRevision?(): number
  snapshot(): PersistedWorkspaceRecord
  /** Load only this entry through the host FS and admit its original bytes without creating an Undo action.
   * Missing entries stay absent; authored deletions must never be resurrected from stale disk bytes.
   */
  materialize(path: string, signal?: AbortSignal): Promise<void>
  discoverDirectory?(path: string, signal?: AbortSignal): Promise<void>
  canEdit(): boolean
  /** Synchronous transaction boundary: recheck editor drafts, then use the shared canonical History owner. */
  commit(changes: CanonicalFileChange[]): void
  /** Persist the current canonical state without opening a Save As dialog. Never replay a mutation. */
  persist(): Promise<boolean>
}

function entryBytes(workspace: PersistedWorkspaceRecord, path: string): Uint8Array<ArrayBuffer> | null {
  const text = workspace.files[path]
  if (text) return new TextEncoder().encode(text.contents)
  const resource = workspace.resources[path]
  return resource?.contentsBase64 === undefined ? null : decodeBase64(resource.contentsBase64)
}
function sameEntry(a: PersistedWorkspaceRecord, b: PersistedWorkspaceRecord, path: string): boolean {
  return a.files[path]?.contents === b.files[path]?.contents &&
    a.resources[path]?.kind === b.resources[path]?.kind &&
    a.resources[path]?.contentsBase64 === b.resources[path]?.contentsBase64 &&
    (a.filePaths?.includes(path) ?? false) === (b.filePaths?.includes(path) ?? false)
}

/** Commands operate on the editor owner's live state. No filesystem, history, or writable shadow state lives here. */
export function createCanonicalWorkspaceFileTools(owner: CanonicalFileOwner): WorkspaceFileTools {
  const identity = owner.identity(), rootPath = owner.snapshot().rootPath
  const current = (signal?: AbortSignal) => {
    signal?.throwIfAborted()
    const snapshot = owner.snapshot()
    if (owner.identity() !== identity || snapshot.rootPath !== rootPath) throw new Error('The Agent workspace is no longer open')
    return snapshot
  }
  const absolute = (file: string) => {
    if (!isCanonicalVirtualWorkspaceRelativePath(file)) throw new Error('Use a canonical workspace-relative file path')
    return createWorkspacePathChild({ rootPath, relativePath: file })
  }
  const load = async (path: string, signal?: AbortSignal) => {
    const snapshot = current(signal)
    if (!snapshot.files[path] && snapshot.resources[path]?.contentsBase64 === undefined) {
      await owner.materialize(path, signal)
    }
    return current(signal)
  }
  const ensureEditable = () => {
    if (!owner.canEdit()) throw new Error('Finish the current composition or source draft before the Agent changes files')
  }
  type PendingChange = {
    file: string
    expectedVersion: string | null
    next:
      | { kind: 'delete' }
      | { kind: 'text'; contents: string }
      | { kind: 'resource'; bytes: Uint8Array<ArrayBuffer>; resourceKind: WorkspaceResource['kind'] }
  }
  const applyChanges = async (
    changes: PendingChange[],
    signal: AbortSignal,
    expectedSourceRevision?: number
  ) => {
    current(signal); ensureEditable()
    if (!changes.length || changes.length > 32) throw new Error('A workspace edit requires between 1 and 32 files')
    const paths = changes.map(({ file }) => absolute(file))
    if (new Set(paths).size !== paths.length) throw new Error('The workspace edit repeats a file path')
    // One file at a time; native reads are bounded independently and never prefetch siblings.
    for (const path of paths) await load(path, signal)
    const before = current(signal)
    const prepared: CanonicalFileChange[] = [], receipts: Array<Record<string, unknown>> = []
    for (const [index, change] of changes.entries()) {
      const path = paths[index], bytes = entryBytes(before, path)
      if (bytes === null && (before.resources[path] || before.filePaths?.includes(path))) {
        throw new Error(`Workspace file bytes are unavailable: ${change.file}`)
      }
      const actual = bytes === null ? null : await sha256(bytes)
      if (actual !== change.expectedVersion) throw new Error(`The file changed after the Agent read it: ${change.file}. Read it again before editing.`)
      if (change.next.kind === 'delete') {
        prepared.push({ path, contents: null })
        receipts.push({ file: change.file, version: null })
      } else if (change.next.kind === 'text') {
        const contents = normalizeSourceFileLineEndings(change.next.contents)
        prepared.push({ path, contents })
        receipts.push({ file: change.file, version: await sha256(contents),
          ...(contents !== change.next.contents ? { lineEndingsNormalized: true } : {}) })
      } else {
        const bytes = change.next.bytes.slice()
        prepared.push({
          path,
          contents: null,
          resource: {
            path,
            kind: change.next.resourceKind,
            contentsBase64: encodeBase64(bytes)
          }
        })
        receipts.push({ file: change.file, version: await sha256(bytes) })
      }
    }
    // Hashing and host reads yield; human input may have changed any touched entry meanwhile.
    const latest = current(signal)
    if (paths.some((path) => !sameEntry(before, latest, path))) throw new Error('A file changed while the Agent prepared this edit; read it again before editing')
    ensureEditable()
    if (expectedSourceRevision !== undefined &&
      owner.sourceRevision?.() !== expectedSourceRevision) {
      throw new Error(
        'The workspace changed after the Agent validated this edit. Read the current files and try again.'
      )
    }
    owner.commit(prepared)
    // The canonical transaction has happened. A failed save is an explicit receipt, not a retryable mutation error.
    let saved = false, persistenceError: string | undefined
    try { saved = await owner.persist() } catch (error) { persistenceError = error instanceof Error ? error.message : String(error) }
    return { files: receipts, applied: true, saved, ...(persistenceError ? { persistenceError } : {}) }
  }
  return {
    async save(signal) {
      current(signal)
      let saved = false, persistenceError: string | undefined
      try { saved = await owner.persist() } catch (error) { persistenceError = error instanceof Error ? error.message : String(error) }
      // A started write settles normally; cancellation must not replay it or imply a rollback.
      current()
      return { saved, ...(persistenceError ? { persistenceError } : {}) }
    },
    async read(file, signal) {
      const path = absolute(file), snapshot = await load(path, signal), bytes = entryBytes(snapshot, path)
      if (bytes === null) throw new Error(`Workspace file is unavailable: ${file}`)
      const hash = await sha256(bytes)
      current(signal)
      return { file, bytes, version: hash, text: snapshot.files[path]?.contents ?? null }
    },
    async list(directory = '', signal) {
      current(signal)
      const parent = directory === '' ? rootPath : absolute(directory)
      await owner.discoverDirectory?.(parent, signal)
      const snapshot = current(signal)
      const paths = new Set([...(snapshot.folders ?? []), ...(snapshot.filePaths ?? []),
        ...Object.keys(snapshot.files), ...Object.keys(snapshot.resources)])
      const folders = new Set(snapshot.folders ?? [])
      const result: Array<{ file: string; kind: 'text' | 'binary' | 'unloaded' | 'directory' }> = []
      for (const path of paths) {
        if (createWorkspacePathParent(path) !== parent) continue
        const file = createWorkspacePathRelative({ rootPath, path })
        if (file) result.push({ file, kind: folders.has(path) ? 'directory' : snapshot.files[path] ? 'text'
          : snapshot.resources[path] ? 'binary' : 'unloaded' })
      }
      return result.sort((a, b) => a.file.localeCompare(b.file))
    },
    async writeText(file, contents, expectedVersion, signal, expectedSourceRevision) {
      if (contents.length > MAX_WORKSPACE_TEXT_CODE_UNITS) {
        throw new Error('Edited source exceeds the text write budget')
      }
      return applyChanges([{
        file,
        expectedVersion,
        next: { kind: 'text', contents }
      }], signal, expectedSourceRevision)
    },
    async writeImport(request, signal, expectedSourceRevision) {
      if (request.contents.length > MAX_WORKSPACE_TEXT_CODE_UNITS) {
        throw new Error('Edited source exceeds the text write budget')
      }
      return applyChanges([
        {
          file: request.file,
          expectedVersion: request.expectedVersion,
          next: { kind: 'text', contents: request.contents }
        },
        ...request.resources.map((resource) => ({
          file: resource.file,
          expectedVersion: null,
          next: {
            kind: 'resource' as const,
            bytes: resource.bytes,
            resourceKind: resource.resourceKind
          }
        }))
      ], signal, expectedSourceRevision)
    },
    async apply(changes, signal, expectedSourceRevision) {
      return applyChanges(changes.map(({ file, expectedVersion, bytes, resourceKind }) => ({
        file,
        expectedVersion,
        next: bytes === null
          ? { kind: 'delete' as const }
          : {
              kind: 'resource' as const,
              bytes,
              resourceKind: resourceKind ?? 'other'
            }
      })), signal, expectedSourceRevision)
    }
  }
}
