import { createHash } from 'node:crypto'
import { lstat, mkdir, readFile, readdir, realpath } from 'node:fs/promises'
import { requireWorkspaceEntryMode } from '@tylina/editor-host/workspace-entry-modes'
import { createWorkspacePathRelative } from '@tylina/editor-host/workspace-path'
import { createNodeWorkspaceFileCommands, type NodeWorkspaceFileChange } from '@tylina/node-runtime/workspace'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import type { PersistedDraftFile } from './drafts'

/** Captured alongside the Draft read, without retaining a second copy of its bytes. */
export interface DraftStorageBaseline { files: Map<string, string>; directories: Set<string> }
export const draftFileHash = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')

/** Source, resources, metadata and directories use the same guarded Node batch as ordinary workspaces. */
export async function writeDraftContents(draft: PersistedDraftFile, baseline?: DraftStorageBaseline): Promise<void> {
  await mkdir(draft.dirPath, { recursive: true })
  const desired = new Map<string, { bytes: Buffer<ArrayBuffer>; mode?: number }>()
  const add = (path: string, bytes: Buffer<ArrayBuffer>, mode?: number) => {
    if (desired.has(path)) throw new Error('Duplicate Draft file destination')
    if (mode !== undefined) requireWorkspaceEntryMode(mode)
    desired.set(path, { bytes, mode })
  }
  add(draft.metadataPath, Buffer.from(`${JSON.stringify(draft.metadata, null, 2)}\n`))
  for (const file of draft.files) add(file.storagePath, Buffer.from(file.contents, 'utf8'), file.mode)
  for (const resource of draft.resources) add(resource.storagePath, Buffer.from(resource.contentsBase64, 'base64'), resource.mode)
  const directories = new Set(draft.directories ?? [])
  for (const path of desired.keys()) {
    await validateDestination(draft.dirPath, path)
    for (let parent = dirname(path); parent !== draft.dirPath; parent = dirname(parent)) directories.add(parent)
  }
  for (const path of directories) {
    await validateDestination(draft.dirPath, path, true)
    if (draft.directoryModes?.[path] !== undefined) requireWorkspaceEntryMode(draft.directoryModes[path])
  }
  const before = baseline ?? await readDraftStorageBaseline(draft.dirPath)
  const local = (path: string) => {
    const value = createWorkspacePathRelative({ rootPath: draft.dirPath, path })
    if (!value) throw new Error('Draft file is outside its workspace')
    return value
  }
  const changes: NodeWorkspaceFileChange[] = []
  for (const path of new Set([...before.files.keys(), ...desired.keys()])) {
    const next = desired.get(path), expectedVersion = before.files.get(path) ?? null
    if ((next ? draftFileHash(next.bytes) : null) === expectedVersion) continue
    changes.push({ file: local(path), expectedVersion, bytes: next?.bytes ?? null, creationMode: next?.mode })
  }
  const folderChanges = [...new Set([...before.directories, ...directories])]
    .filter(path => before.directories.has(path) !== directories.has(path))
    .map(path => ({ directory: local(path), expected: before.directories.has(path), next: directories.has(path),
      creationMode: draft.directoryModes?.[path] }))
  if (!changes.length && !folderChanges.length) return
  const commands = createNodeWorkspaceFileCommands(await realpath(draft.dirPath))
  try { await commands.apply(changes, undefined, folderChanges) }
  finally { await commands.close() }
}

/** Used by explicit storage writes; normal saves capture hashes during their existing workspace read. */
async function readDraftStorageBaseline(root: string): Promise<DraftStorageBaseline> {
  const baseline: DraftStorageBaseline = { files: new Map(), directories: new Set() }
  const visit = async (directory: string) => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name)
      if (entry.isDirectory()) { baseline.directories.add(path); await visit(path) }
      else if (entry.isFile()) baseline.files.set(path, draftFileHash(await readFile(path)))
    }
  }
  await visit(root)
  return baseline
}

async function validateDestination(root: string, path: string, directory = false): Promise<void> {
  const local = relative(root, path)
  if (!local || isAbsolute(local) || local.split(sep).includes('..')) throw new Error('Draft file is outside its workspace')
  let current = path
  while (true) {
    const stats = await lstat(current).catch(error => {
      if (hasCode(error, 'ENOENT')) return null
      throw error
    })
    if (stats?.isSymbolicLink() || (stats && (current === path && !directory ? !stats.isFile() : !stats.isDirectory()))) {
      throw new Error('Draft file destination has an unsupported filesystem entry')
    }
    if (current === root) break
    current = dirname(current)
  }
}

function hasCode(error: unknown, ...codes: string[]): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && codes.includes(String(error.code))
}
