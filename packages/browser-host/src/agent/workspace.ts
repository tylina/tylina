import { decodedBase64ByteLength } from '@tylina/editor-host/base64'
import { sha256 } from '@tylina/agent-tools/crypto'
import { createWorkspacePathChild, createWorkspacePathRelative, createWorkspacePathParent } from '@tylina/editor-host/workspace-path'
import { decodeEditableUtf8Text } from '@tylina/editor-host/workspace-text-content'
import { normalizeSourceFileLineEndings } from '@tylina/editor-host/source-line-endings'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import type { BrowserWorkspaceStore } from '../workspace/store'
import type { createBrowserLifecycle } from '../lifecycle'
import { addFiles, decodeBase64, WORKSPACE_FILE_LIMIT, WORKSPACE_SIZE_LIMIT } from '../workspace/bytes'
import { validateWorkspace } from '../workspace/model'
import type { WorkerTransportOptions } from '@tylina/document-intelligence/protocol'

export interface AgentFileChange { file: string; expectedVersion: string | null; bytes: Uint8Array<ArrayBuffer> | null }
export const agentWorkspaceFileBytes = (workspace: PersistedWorkspaceRecord, path: string): Uint8Array<ArrayBuffer> | null => {
  const file = workspace.files[path], resource = workspace.resources[path]
  if (file) return new TextEncoder().encode(file.contents)
  if (resource?.contentsBase64 !== undefined) return decodeBase64(resource.contentsBase64)
  return null
}
const bytesAt = agentWorkspaceFileBytes
function sameEntry(left: PersistedWorkspaceRecord, right: PersistedWorkspaceRecord, path: string): boolean {
  return left.files[path]?.contents === right.files[path]?.contents &&
    left.resources[path]?.contentsBase64 === right.resources[path]?.contentsBase64 &&
    Boolean(left.resources[path]) === Boolean(right.resources[path])
}

/** Browser filesystem writes use the same external-change transaction as native Agent edits. */
export function createAgentWorkspace(rootPath: string, store: BrowserWorkspaceStore,
  lifecycle: ReturnType<typeof createBrowserLifecycle>, resolveFiles?: WorkerTransportOptions['resolveFiles'],
  resolveDirectory?: (rootPath: string, path: string, signal?: AbortSignal) => Promise<void>) {
  const absolute = (file: string) => createWorkspacePathChild({ rootPath, relativePath: file })
  const snapshot = () => {
    const workspace = lifecycle.snapshot()
    if (!lifecycle.isReady() || workspace?.rootPath !== rootPath) throw new Error('The Agent workspace is no longer open')
    return workspace
  }
  const materialize = async (paths: string[], signal = new AbortController().signal) => {
    const current = snapshot()
    const missing = paths.filter((path) => !current.files[path] && !current.resources[path])
    if (!resolveFiles || !missing.length) return
    await resolveFiles(rootPath, missing, signal)
    signal.throwIfAborted()
    const stored = await store.database.readWorkspace(rootPath)
    signal.throwIfAborted()
    // A fresh canonical Draft may not have its first persisted record yet.
    // Editor lifetime comes from the live owner; apply still saves and checks the disk transaction.
    snapshot()
    if (!stored) return
    const available = missing.filter((path) => stored.files[path] || stored.resources[path])
    if (available.length) await waitForExternalChange(stored, available, lifecycle)
    signal.throwIfAborted()
  }
  const canWrite = () => {
    if (!lifecycle.canChangeWorkspace()) throw new Error('Finish the current composition or source draft before the Agent changes files')
  }
  const apply = async (changes: AgentFileChange[], signal: AbortSignal) => {
    signal.throwIfAborted(); canWrite()
    if (!changes.length || changes.length > 2048) throw new Error('A workspace edit requires between 1 and 2048 file changes')
    const paths = changes.map((change) => absolute(change.file))
    await materialize(paths, signal)
    const before = snapshot()
    if (new Set(paths).size !== paths.length) throw new Error('The workspace edit repeats a file path')
    const prepared = changes.map((change, index) => {
      const bytes = change.bytes?.slice() ?? null
      const text = bytes === null ? null : decodeEditableUtf8Text(bytes, paths[index])
      const canonical = text === null ? null : normalizeSourceFileLineEndings(text)
      const lineEndingsNormalized = canonical !== text
      return { ...change, bytes: lineEndingsNormalized ? new TextEncoder().encode(canonical!) : bytes,
        ...(lineEndingsNormalized ? { lineEndingsNormalized: true } : {}) }
    })
    for (const [index, change] of prepared.entries()) {
      const bytes = bytesAt(before, paths[index])
      const actual = bytes === null ? null : await sha256(bytes)
      if (actual !== change.expectedVersion) throw new Error(`The file changed after the Agent read it: ${change.file}. Read it again before editing.`)
    }
    const ensureCurrent = (record: PersistedWorkspaceRecord) => {
      if (record.rootPath !== rootPath || paths.some((path) => !sameEntry(before, record, path))) {
        throw new Error('A file changed while the Agent prepared this edit; read it again before editing')
      }
    }
    ensureCurrent(snapshot()); canWrite(); signal.throwIfAborted()
    if (!await lifecycle.save()) throw new Error('Resolve the workspace save issue before the Agent changes files')
    ensureCurrent(snapshot()); canWrite(); signal.throwIfAborted()
    const next = await store.database.transaction(async (transaction) => {
      const saved = await transaction.readWorkspace(rootPath)
      if (!saved) throw new Error('The Agent workspace was removed')
      const live = snapshot()
      ensureCurrent(saved); ensureCurrent(live); canWrite(); signal.throwIfAborted()
      const next = structuredClone(saved)
      next.mainFilePath = live.mainFilePath
      next.activeSourceFilePath = live.activeSourceFilePath
      next.documentFileNavigationPolicy = live.documentFileNavigationPolicy
      for (const path of paths) { delete next.files[path]; delete next.resources[path] }
      next.filePaths = next.filePaths?.filter((path) => !paths.includes(path))
      addFiles(next, rootPath, prepared.flatMap((change) => change.bytes ? [{ path: change.file, bytes: change.bytes }] : []))
      const materializedPaths = [...Object.keys(next.files), ...Object.keys(next.resources)]
      if (materializedPaths.length > WORKSPACE_FILE_LIMIT) throw new Error('The workspace exceeds its file limit')
      let size = 0
      for (const path of materializedPaths) {
        const text = next.files[path]
        size += text ? new TextEncoder().encode(text.contents).length
          : decodedBase64ByteLength(next.resources[path].contentsBase64!)
        if (size > WORKSPACE_SIZE_LIMIT) throw new Error('The workspace exceeds its size limit')
      }
      if (next.mainFilePath && !next.files[next.mainFilePath]) next.mainFilePath = null
      if (next.activeSourceFilePath && !next.files[next.activeSourceFilePath]) next.activeSourceFilePath = next.mainFilePath
      next.diskRevision = crypto.randomUUID()
      validateWorkspace(next)
      transaction.writeWorkspace(next)
      return next
    })
    // Do not acknowledge this external revision as an editor save before reconciliation.
    const applied = waitForExternalChange(next, paths, lifecycle)
    const currentMain = lifecycle.location()?.mainFilePath
    store.notifyExternalChange({ rootPath, changedPaths: paths,
      ...(currentMain && paths.includes(currentMain) && !next.files[currentMain] ? { mainFilePath: null } : {}) })
    await applied
    return { files: await Promise.all(prepared.map(async (change) => ({ file: change.file,
      version: change.bytes === null ? null : await sha256(change.bytes),
      ...(change.lineEndingsNormalized ? { lineEndingsNormalized: true } : {}) }))) }
  }
  return { snapshot, sourceIdentity: lifecycle.sourceIdentity, apply,
    async read(file: string, signal?: AbortSignal) {
      signal?.throwIfAborted()
      const path = absolute(file)
      await materialize([path], signal)
      const workspace = snapshot(), bytes = bytesAt(workspace, path)
      if (!bytes) throw new Error(`Workspace file is unavailable: ${file}`)
      const hash = await sha256(bytes)
      signal?.throwIfAborted()
      return { file, bytes, version: hash, text: workspace.files[path]?.contents ?? null }
    },
    async list(directory?: string, signal?: AbortSignal) {
      let workspace = snapshot()
      if (directory === undefined && resolveDirectory) directory = ''
      const parent = directory === undefined ? undefined : directory ? absolute(directory) : rootPath
      if (parent && resolveDirectory) {
        await resolveDirectory(rootPath, parent, signal)
        workspace = await store.read(rootPath) ?? snapshot()
      }
      const folders = new Set(workspace.folders)
      return [...new Set([...workspace.filePaths ?? [], ...Object.keys(workspace.files), ...Object.keys(workspace.resources), ...folders])]
        .filter((path) => parent === undefined || createWorkspacePathParent(path) === parent).map((path) => ({
        file: createWorkspacePathRelative({ rootPath, path })!, kind: folders.has(path) ? 'directory' as const : workspace.files[path] ? 'text' as const : workspace.resources[path] ? 'binary' as const : 'unloaded' as const
      })).sort((left, right) => left.file.localeCompare(right.file, 'en'))
    },
    async writeText(file: string, contents: string, expectedVersion: string | null, signal: AbortSignal) {
      const bytes = new TextEncoder().encode(contents)
      if (decodeEditableUtf8Text(bytes, file) !== contents) throw new Error('Write text requires a supported UTF-8 text file')
      return apply([{ file, expectedVersion, bytes }], signal)
    }
  }
}

function waitForExternalChange(expected: PersistedWorkspaceRecord, paths: string[], lifecycle: ReturnType<typeof createBrowserLifecycle>) {
  return new Promise<void>((resolve, reject) => {
    const finish = (error?: Error) => { clearTimeout(timer); stop(); if (error) reject(error); else resolve() }
    const check = (workspace: PersistedWorkspaceRecord | null) => {
      if (workspace?.rootPath !== expected.rootPath) {
        finish(new Error('The changes were stored, but the editor switched workspaces. Reopen the workspace to review them.')); return
      }
      if (paths.every((path) => sameEntry(workspace, expected, path))) finish()
    }
    const stop = lifecycle.subscribeWorkspace(check)
    const timer = setTimeout(() => finish(new Error('The changes were stored but need review in the editor. Check for an external-edit conflict before continuing.')), 10_000)
    check(lifecycle.snapshot())
  })
}
