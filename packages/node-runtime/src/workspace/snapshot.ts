import { requireWorkspaceEntryMode } from '@tylina/editor-host/workspace-entry-modes'
import { createHash } from 'node:crypto'
import { constants, type BigIntStats } from 'node:fs'
import { lstat, open, readdir } from 'node:fs/promises'
import { basename, join, posix } from 'node:path'
import type { EmbeddedWorkspace } from '@tylina/editor-host/embedded-workspace'
import { decodeEditableUtf8Text } from '@tylina/editor-host/workspace-text-content'
import { checkWorkspacePath, excludedWorkspaceDirectories, isFileError, nativeWorkspacePath, requireWorkspaceRelativePath } from './paths'

export const fileSizeLimit = 64 * 1024 * 1024
export const workspaceSizeLimit = 128 * 1024 * 1024
export const workspaceFileLimit = 4096
export interface WorkspaceFile {
  bytes: Buffer; hash: string; version: string; mode?: number
  /** Explicitly preserved import permissions; ordinary new files retain the process umask. */
  creationMode?: number
}
export interface DiskSnapshot { files: Map<string, WorkspaceFile>; folders: Set<string>; folderModes?: Map<string, number>; revision: string }
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
export const fileVersion = (info: BigIntStats) => [info.dev, info.ino, info.size, info.ctimeNs, info.mtimeNs, info.mode].join(':')

export async function readProjectFile(root: string, path: string, cached?: WorkspaceFile): Promise<WorkspaceFile | null> {
  await checkWorkspacePath(root, path)
  const target = nativeWorkspacePath(root, path)
  const handle = await open(target, constants.O_RDONLY | constants.O_NOFOLLOW)
    .catch((error) => { if (isFileError(error, 'ENOENT')) return null; throw error })
  if (!handle) return null
  try {
    const info = await handle.stat({ bigint: true })
    if (!info.isFile() || info.size > BigInt(fileSizeLimit)) throw new Error(`Not a regular project file under 64 MB: ${path}`)
    const version = fileVersion(info)
    if (cached?.version === version) return cached
    const bytes = Buffer.alloc(Number(info.size) + 1)
    let offset = 0
    while (offset < bytes.length) {
      const read = await handle.read(bytes, offset, bytes.length - offset, offset)
      if (!read.bytesRead) break
      offset += read.bytesRead
    }
    if (offset !== Number(info.size) || fileVersion(await handle.stat({ bigint: true })) !== version ||
      fileVersion(await lstat(target, { bigint: true })) !== version) throw new Error(`The project file changed while being read: ${path}`)
    await checkWorkspacePath(root, path)
    const content = bytes.subarray(0, offset)
    return { bytes: content, hash: hash(content), version, mode: Number(info.mode) }
  } finally { await handle.close() }
}

export function snapshotRevision(files: ReadonlyMap<string, Pick<WorkspaceFile, 'hash'>>, folders: ReadonlySet<string>): string {
  const digest = createHash('sha256')
  for (const path of [...folders].sort()) digest.update(JSON.stringify(['directory', path]))
  for (const [path, file] of [...files].sort(([a], [b]) => a.localeCompare(b, 'en'))) digest.update(JSON.stringify(['file', path, file.hash]))
  return digest.digest('hex')
}

/** Metadata is scanned on refresh; unchanged source, fonts and images retain their cached bytes. */
export async function readProjectSnapshot(root: string, previous?: DiskSnapshot): Promise<DiskSnapshot> {
  await checkWorkspacePath(root)
  const files = new Map<string, WorkspaceFile>(), folders = new Set<string>(), folderModes = new Map<string, number>()
  let totalBytes = 0, entries = 0
  const walk = async (directory: string, prefix: string) => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (excludedWorkspaceDirectories.has(entry.name)) continue
      if (++entries > workspaceFileLimit * 2) throw new Error('Choose a smaller project directory (at most 8192 entries)')
      const path = prefix ? posix.join(prefix, entry.name) : entry.name
      requireWorkspaceRelativePath(path)
      if (entry.isDirectory()) {
        await checkWorkspacePath(root, path)
        folderModes.set(path, (await lstat(join(directory, entry.name))).mode & 0o777)
        folders.add(path); await walk(join(directory, entry.name), path)
      } else {
        if (!entry.isFile()) throw new Error(`Unsupported project entry: ${path}`)
        if (files.size >= workspaceFileLimit) throw new Error('Choose a smaller project directory (at most 4096 files)')
        const file = await readProjectFile(root, path, previous?.files.get(path))
        if (!file) throw new Error(`The project changed while being read: ${path}`)
        totalBytes += file.bytes.length
        if (totalBytes > workspaceSizeLimit) throw new Error('Choose a smaller project directory (at most 128 MB)')
        files.set(path, file)
      }
    }
  }
  await walk(root, '')
  await checkWorkspacePath(root)
  return { files, folders, folderModes, revision: snapshotRevision(files, folders) }
}

export function workspaceFromSnapshot(root: string, snapshot: DiskSnapshot, selection?: Pick<EmbeddedWorkspace, 'mainFile' | 'activeFile'>): EmbeddedWorkspace {
  const files: EmbeddedWorkspace['files'] = {}, resources: NonNullable<EmbeddedWorkspace['resources']> = {}
  for (const [path, file] of snapshot.files) {
    const text = decodeEditableUtf8Text(file.bytes, path)
    if (text === null) Object.defineProperty(resources, path, { value: Uint8Array.from(file.bytes), enumerable: true, writable: true, configurable: true })
    else Object.defineProperty(files, path, { value: text, enumerable: true, writable: true, configurable: true })
  }
  const mainFile = selection?.mainFile && Object.hasOwn(files, selection.mainFile) ? selection.mainFile : null
  const activeFile = selection?.activeFile && Object.hasOwn(files, selection.activeFile) ? selection.activeFile : mainFile
  return { name: basename(root), files, resources, entryModes: Object.fromEntries([
    ...(snapshot.folderModes ?? []), ...[...snapshot.files].flatMap(([path, file]) => file.mode === undefined ? [] : [[path, file.mode & 0o777]])
  ]), folders: [...snapshot.folders].sort(), mainFile, activeFile }
}

export function snapshotFromWorkspace(workspace: EmbeddedWorkspace): DiskSnapshot {
  if (!workspace || typeof workspace.name !== 'string' || !workspace.files || typeof workspace.files !== 'object' || Array.isArray(workspace.files)) {
    throw new Error('Invalid document workspace')
  }
  const files = new Map<string, WorkspaceFile>(), folders = new Set<string>()
  let total = 0
  const add = (path: string, bytes: Buffer) => {
    requireWorkspaceRelativePath(path)
    if (files.has(path)) throw new Error(`Duplicate project file: ${path}`)
    total += bytes.length
    if (bytes.length > fileSizeLimit || total > workspaceSizeLimit || files.size >= workspaceFileLimit) throw new Error('The project exceeds its file or byte limit')
    const creationMode = workspace.entryModes && Object.hasOwn(workspace.entryModes, path)
      ? requireWorkspaceEntryMode(workspace.entryModes[path]) : undefined
    files.set(path, { bytes, hash: hash(bytes), version: '', mode: 0o666, creationMode })
  }
  for (const [path, text] of Object.entries(workspace.files)) {
    if (typeof text !== 'string' || Buffer.byteLength(text) > fileSizeLimit) throw new Error('Invalid project text')
    const bytes = Buffer.from(text, 'utf8')
    if (bytes.toString('utf8') !== text) throw new Error('Project text is not valid UTF-8')
    add(path, bytes)
  }
  for (const [path, bytes] of Object.entries(workspace.resources ?? {})) {
    if (!(bytes instanceof Uint8Array) || bytes.length > fileSizeLimit) throw new Error('Invalid project resource')
    add(path, Buffer.from(bytes))
  }
  if (workspace.folders && (!Array.isArray(workspace.folders) || workspace.folders.length > workspaceFileLimit)) throw new Error('Invalid project folders')
  for (const path of workspace.folders ?? []) folders.add(requireWorkspaceRelativePath(path))
  for (const path of [...files.keys(), ...folders]) {
    if (files.has(path) && folders.has(path)) throw new Error('A file occupies a project folder')
    let parent = posix.dirname(path)
    while (parent !== '.') {
      if (files.has(parent)) throw new Error('A file occupies a project parent folder')
      folders.add(parent); parent = posix.dirname(parent)
    }
  }
  if (folders.size > workspaceFileLimit) throw new Error('The project has too many folders')
  for (const path of [workspace.mainFile, workspace.activeFile]) {
    if (path !== null && path !== undefined && !Object.hasOwn(workspace.files, path)) throw new Error('The selected source file is missing')
  }
  if (workspace.mainFile !== null && typeof workspace.mainFile !== 'string') throw new Error('Invalid project main file')
  const folderModes = new Map([...folders].flatMap(path => workspace.entryModes && Object.hasOwn(workspace.entryModes, path)
    ? [[path, requireWorkspaceEntryMode(workspace.entryModes[path])] as const] : []))
  return { files, folders, folderModes, revision: snapshotRevision(files, folders) }
}
