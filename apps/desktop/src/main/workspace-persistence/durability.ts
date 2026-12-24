import { WorkspaceVersionConflict } from '@tylina/node-runtime/workspace'
import { commitWorkspaceFileChanges } from './file-transaction'
import { materializedWorkspaceFilePaths } from '@tylina/editor-host/workspace-materialized-files'
import { constants } from 'node:fs'
import { access, readFile } from 'node:fs/promises'
import { basename, dirname, extname, join, relative, resolve } from 'node:path'

import {
  createTypstSourceSummary,
  type PersistedWorkspaceOpenResult,
  type PersistedWorkspaceRecord,
  type WorkspaceMainFileRestoreResult,
  type WorkspaceSaveResult
} from '@tylina/editor-host/workspace-persistence'
import { isNodeErrorCode } from './normalization'
import { isUntitledDraftRootPath } from './drafts'
import { isPathInsideWorkspace } from './path-boundary'
import { readSavedFileWorkspace } from './saved-file-workspace'
import { createWorkspaceFileChanges, decodeWorkspaceFileContents } from './file-changes'
import {
  createWorkspaceRecordFromFolder,
  createWorkspaceRecordFromTypstFile
} from './workspace-record'
import {
  writeAtomicBufferFile,
  writeAtomicTextFile,
  writeNewAtomicTextFile
} from './atomic-file'

export async function restoreMissingExternalWorkspaceMainFile({
  workspace,
  baseline,
  scope = 'workspace'
}: {
  workspace: PersistedWorkspaceRecord
  baseline: PersistedWorkspaceRecord
  scope?: 'file' | 'workspace'
}): Promise<WorkspaceMainFileRestoreResult> {
  const rootPath = resolve(workspace.rootPath)
  const mainFilePath = workspace.mainFilePath
  const mainFile = mainFilePath ? workspace.files[mainFilePath] : null
  if (
    !mainFilePath ||
    !mainFile ||
    isUntitledDraftRootPath(workspace.rootPath) ||
    resolve(baseline.rootPath) !== rootPath ||
    baseline.mainFilePath !== mainFilePath ||
    !baseline.files[mainFilePath]
  ) {
    throw new Error('Main file recovery requires a matching external disk baseline')
  }
  assertWorkspacePaths(rootPath, [mainFilePath])

  const parentPath = dirname(mainFilePath)
  const parent = await readOptionalDirectory(parentPath)
  if (!parent) return { status: 'parent-missing', paths: [parentPath] }
  if (await readOptionalFile(mainFilePath)) {
    return { status: 'conflict', paths: [mainFilePath] }
  }

  try {
    const writeStatus = await writeNewAtomicTextFile(mainFilePath, mainFile.contents)
    if (writeStatus === 'exists') {
      return { status: 'conflict', paths: [mainFilePath] }
    }
    if (writeStatus === 'parent-missing') {
      return { status: 'parent-missing', paths: [parentPath] }
    }
  } catch (error) {
    if (isReadOnlyFileSystemError(error)) {
      return { status: 'read-only', paths: [mainFilePath] }
    }
    throw error
  }

  const savedWorkspace = scope === 'file'
    ? await createWorkspaceRecordFromTypstFile(mainFilePath)
    : await createWorkspaceRecordFromFolder(
        rootPath,
        mainFilePath,
        materializedWorkspaceFilePaths(workspace)
      )
  if (!savedWorkspace) {
    throw new Error('Restored workspace could not be read back from disk')
  }
  return {
    status: 'restored',
    workspace: preserveWorkspaceNavigation(savedWorkspace, workspace)
  }
}

export async function writeExternalWorkspaceChanges({
  workspace,
  baseline,
  scope = 'workspace'
}: {
  workspace: PersistedWorkspaceRecord
  baseline: PersistedWorkspaceRecord
  scope?: 'file' | 'workspace'
}): Promise<WorkspaceSaveResult> {
  const rootPath = resolve(workspace.rootPath)
  if (
    isUntitledDraftRootPath(workspace.rootPath) ||
    resolve(baseline.rootPath) !== rootPath
  ) {
    throw new Error('External workspace save requires a matching disk baseline')
  }

  const changes = createWorkspaceFileChanges(workspace, baseline)
  const beforeFolders = new Set(baseline.folders), nextFolders = new Set(workspace.folders ?? baseline.folders)
  const paths = [...changes.map((change) => change.path),
    ...[...new Set([...beforeFolders, ...nextFolders])].filter(path => beforeFolders.has(path) !== nextFolders.has(path))]
  assertWorkspacePaths(rootPath, paths)

  const conflictPaths: string[] = [], alreadyDeleted = new Set<string>()
  for (const change of changes) {
    if (change.expected === undefined) {
      conflictPaths.push(change.path)
      continue
    }
    const actual = await readOptionalFile(change.path)
    // Already absent deletion targets are harmless. Replacements require an exact byte baseline.
    if (change.next === null && actual === null) { alreadyDeleted.add(change.path); continue }
    if (change.expected === null ? actual !== null
      : actual === null || !actual.equals(decodeWorkspaceFileContents(change.expected))) {
      conflictPaths.push(change.path)
    }
  }
  if (conflictPaths.length > 0) {
    return { status: 'conflict', paths: conflictPaths }
  }

  for (const path of paths) {
    try {
      await access(path, constants.W_OK)
    } catch (error) {
      if (isNodeErrorCode(error, 'ENOENT')) {
        // A new workspace resource has no existing file to check. Its parent
        // directory is validated by the atomic write below.
        continue
      }
      if (isReadOnlyFileSystemError(error)) {
        return { status: 'read-only', paths }
      }
      throw error
    }
  }

  try {
    await commitWorkspaceFileChanges(rootPath, changes.filter(change => !alreadyDeleted.has(change.path)),
      baseline.folders, workspace.folders, workspace.entryModes)
  } catch (error) {
    if (error instanceof WorkspaceVersionConflict) return { status: 'conflict', paths }
    if (isReadOnlyFileSystemError(error)) {
      return { status: 'read-only', paths }
    }
    throw error
  }

  const savedWorkspace = scope === 'file' && workspace.mainFilePath
    ? await readSavedFileWorkspace(workspace)
    : await createWorkspaceRecordFromFolder(
        rootPath,
        workspace.mainFilePath,
        materializedWorkspaceFilePaths(workspace)
      )
  if (!savedWorkspace) {
    throw new Error('Saved workspace could not be read back from disk')
  }
  return {
    status: 'saved',
    workspace: preserveWorkspaceNavigation(savedWorkspace, workspace)
  }
}

export function isReadOnlyFileSystemError(error: unknown): boolean {
  return ['EACCES', 'EPERM', 'EROFS'].some((code) => isNodeErrorCode(error, code))
}

export async function writeWorkspaceAs({
  workspace,
  destinationPath,
  now
}: {
  workspace: PersistedWorkspaceRecord
  destinationPath: string
  now: number
}): Promise<WorkspaceSaveResult & { result?: PersistedWorkspaceOpenResult }> {
  const mainFilePath = workspace.mainFilePath
  const mainFile = mainFilePath ? workspace.files[mainFilePath] : null
  if (!mainFilePath || !mainFile) {
    throw new Error('Save As requires a Typst main file and destination')
  }

  const destinationExtension = extname(destinationPath)
  if (destinationExtension && destinationExtension.toLowerCase() !== '.typ') {
    throw new Error('Save As destination must be a .typ file')
  }
  const resolvedDestinationPath = resolve(
    destinationExtension ? destinationPath : `${destinationPath}.typ`
  )
  if (isUntitledDraftRootPath(workspace.rootPath)) {
    const mappedEntries = createDraftDestinationEntries({
      workspace,
      destinationPath: resolvedDestinationPath
    })
    const supportingConflicts: string[] = []
    for (const entry of mappedEntries) {
      if (entry.path === resolvedDestinationPath) continue
      const actual = await readOptionalFile(entry.path)
      if (actual !== null && !actual.equals(entry.contents)) {
        supportingConflicts.push(entry.path)
      }
    }
    if (supportingConflicts.length > 0) {
      return { status: 'conflict', paths: supportingConflicts }
    }
    for (const entry of mappedEntries) {
      await writeAtomicBufferFile(entry.path, entry.contents)
    }
  } else {
    await writeAtomicTextFile(resolvedDestinationPath, mainFile.contents)
  }

  const savedWorkspace = isUntitledDraftRootPath(workspace.rootPath)
    ? await createWorkspaceRecordFromFolder(dirname(resolvedDestinationPath), resolvedDestinationPath)
    : await createWorkspaceRecordFromTypstFile(resolvedDestinationPath)
  if (!savedWorkspace) {
    throw new Error('Saved Typst file could not be opened')
  }
  const result: PersistedWorkspaceOpenResult = {
    workspace: savedWorkspace,
    recentEntry: {
      kind: 'file',
      rootPath: resolvedDestinationPath,
      mainFilePath: resolvedDestinationPath,
      label: basename(resolvedDestinationPath),
      contentSummary: createTypstSourceSummary(
        savedWorkspace.files[resolvedDestinationPath]?.contents
      ),
      updatedAt: now
    }
  }
  return { status: 'saved', workspace: savedWorkspace, result }
}

function createDraftDestinationEntries({
  workspace,
  destinationPath
}: {
  workspace: PersistedWorkspaceRecord
  destinationPath: string
}): Array<{ path: string; contents: Buffer }> {
  const rootPath = resolve(workspace.rootPath)
  const destinationRootPath = dirname(destinationPath)
  const entries = new Map<string, Buffer>()

  for (const file of Object.values(workspace.files)) {
    assertWorkspacePaths(rootPath, [file.path])
    const path = file.path === workspace.mainFilePath
      ? destinationPath
      : join(destinationRootPath, relative(rootPath, resolve(file.path)))
    addMappedEntry(entries, path, Buffer.from(file.contents, 'utf8'))
  }
  for (const resource of Object.values(workspace.resources)) {
    if (resource.contentsBase64 === undefined) continue
    assertWorkspacePaths(rootPath, [resource.path])
    const path = join(destinationRootPath, relative(rootPath, resolve(resource.path)))
    addMappedEntry(entries, path, Buffer.from(resource.contentsBase64, 'base64'))
  }

  return Array.from(entries, ([path, contents]) => ({ path, contents }))
}

function addMappedEntry(entries: Map<string, Buffer>, path: string, contents: Buffer): void {
  const resolvedPath = resolve(path)
  if (entries.has(resolvedPath)) {
    throw new Error(`Multiple draft entries map to ${resolvedPath}`)
  }
  entries.set(resolvedPath, contents)
}

function assertWorkspacePaths(rootPath: string, paths: string[]): void {
  if (
    paths.some((path) =>
      !isPathInsideWorkspace({ rootPath, path: resolve(path), allowRoot: false })
    )
  ) {
    throw new Error('Workspace save contains a path outside its root')
  }
}

async function readOptionalFile(path: string): Promise<Buffer | null> {
  try {
    return await readFile(path)
  } catch (error) {
    if (isNodeErrorCode(error, 'ENOENT')) return null
    throw error
  }
}

async function readOptionalDirectory(path: string): Promise<boolean> {
  try {
    return (await access(path, constants.W_OK), true)
  } catch (error) {
    if (isNodeErrorCode(error, 'ENOENT')) return false
    if (isReadOnlyFileSystemError(error)) return true
    throw error
  }
}

function preserveWorkspaceNavigation(
  saved: PersistedWorkspaceRecord,
  current: PersistedWorkspaceRecord
): PersistedWorkspaceRecord {
  return {
    ...saved,
    activeSourceFilePath:
      current.activeSourceFilePath && saved.files[current.activeSourceFilePath]
        ? current.activeSourceFilePath
        : saved.mainFilePath,
    ...(current.documentFileNavigationPolicy
      ? { documentFileNavigationPolicy: current.documentFileNavigationPolicy }
      : {})
  }
}
