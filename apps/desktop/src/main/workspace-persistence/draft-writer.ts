import { chmod, lstat, mkdir, readFile, readdir, rm, rmdir } from 'node:fs/promises'
import { requireWorkspaceEntryMode } from '@tylina/editor-host/workspace-entry-modes'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import type { PersistedDraftFile } from './drafts'
import { writeAtomicBufferFile, writeAtomicTextFile } from './atomic-file'

/** Keep the watched root and every old file until replacement contents have been written successfully. */
export async function writeDraftContents(draft: PersistedDraftFile): Promise<void> {
  await mkdir(draft.dirPath, { recursive: true })
  const destinations = [draft.metadataPath, ...draft.files.map(file => file.storagePath),
    ...draft.resources.map(resource => resource.storagePath)]
  if (new Set(destinations).size !== destinations.length) throw new Error('Duplicate Draft file destination')
  for (const path of destinations) await validateDestination(draft.dirPath, path)
  for (const path of draft.directories ?? []) {
    await validateDestination(draft.dirPath, path, true)
    if (draft.directoryModes?.[path] !== undefined) requireWorkspaceEntryMode(draft.directoryModes[path])
  }

  const previousFiles: string[] = [], previousDirectories: string[] = []
  await collectFiles(draft.dirPath, previousFiles, previousDirectories)
  const createdDirectories: string[] = []
  for (const path of [...draft.directories ?? []].sort((a, b) => a.length - b.length)) {
    if (previousDirectories.includes(path)) continue
    const mode = draft.directoryModes?.[path]
    await mkdir(dirname(path), { recursive: true })
    try {
      await mkdir(path, mode === undefined ? undefined : { mode: mode | 0o700 })
      createdDirectories.push(path)
    } catch (error) {
      if (!hasCode(error, 'EEXIST')) throw error
      // Another writer owns this directory. Validate its kind without changing its permissions.
      await validateDestination(draft.dirPath, path, true)
    }
  }
  for (const file of draft.files) {
    if (!await hasBytes(file.storagePath, Buffer.from(file.contents, 'utf8'))) {
      await writeAtomicTextFile(file.storagePath, file.contents, file.mode)
    }
  }
  for (const resource of draft.resources) {
    const bytes = Buffer.from(resource.contentsBase64, 'base64')
    if (!await hasBytes(resource.storagePath, bytes)) await writeAtomicBufferFile(resource.storagePath, bytes, resource.mode)
  }
  for (const path of createdDirectories.reverse()) {
    const mode = draft.directoryModes?.[path]
    if (mode !== undefined) await chmod(path, mode)
  }
  // A failed content write must not announce a new main or delete files from the previous snapshot.
  await writeAtomicTextFile(draft.metadataPath, `${JSON.stringify(draft.metadata, null, 2)}\n`)
  const retained = new Set(destinations)
  for (const path of previousFiles) if (!retained.has(path)) await rm(path, { force: true })
  // Only remove empty directories. In particular, never recursively remove a concurrent new file.
  for (const path of previousDirectories.reverse()) {
    if (draft.directories?.includes(path)) continue
    try { await rmdir(path) }
    catch (error) { if (!hasCode(error, 'ENOTEMPTY', 'EEXIST', 'ENOENT')) throw error }
  }
}

async function hasBytes(path: string, bytes: Buffer): Promise<boolean> {
  try { return (await readFile(path)).equals(bytes) }
  catch (error) { if (hasCode(error, 'ENOENT')) return false; throw error }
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

async function collectFiles(root: string, files: string[], directories: string[]): Promise<void> {
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const path = join(root, entry.name)
    if (entry.isDirectory()) {
      directories.push(path)
      await collectFiles(path, files, directories)
    } else if (entry.isFile()) files.push(path)
  }
}

function hasCode(error: unknown, ...codes: string[]): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && codes.includes(String(error.code))
}
