import type { PersistedWorkspaceRecord, WorkspacePathMove } from '@tylina/editor-host/workspace-persistence'
import type { WorkspaceEntryOwner } from './directory-entry-actions'
import type { PrepareRenameReferences } from './use-rename-references'
import { isWorkspaceContentDirty } from './durability-model'
import { RenameReferenceFilesNeeded } from './rename-reference-plan'
import { prepareWorkspaceEntryHistory } from './workspace-entry-history'

function assertCurrent(owner: WorkspaceEntryOwner, identity: unknown, expected: PersistedWorkspaceRecord, admittedPath?: string) {
  const current = owner.snapshot()
  const compared = { ...current, files: { ...current.files }, resources: { ...current.resources } }
  if (admittedPath && !expected.files[admittedPath]) {
    delete compared.files[admittedPath]
    if (expected.resources[admittedPath]) compared.resources[admittedPath] = expected.resources[admittedPath]
    else delete compared.resources[admittedPath]
  }
  const paths = new Set(current.filePaths ?? Object.keys(current.files))
  if (admittedPath && !expected.filePaths?.includes(admittedPath) && !expected.files[admittedPath]) paths.delete(admittedPath)
  const expectedPaths = new Set(expected.filePaths ?? Object.keys(expected.files))
  if (owner.identity() !== identity || !owner.canEdit() || current.mainFilePath !== expected.mainFilePath ||
    current.diskRevision !== expected.diskRevision || paths.size !== expectedPaths.size ||
    [...paths].some(path => !expectedPaths.has(path)) || isWorkspaceContentDirty({ current: compared, baseline: expected })) {
    throw new Error('The workspace changed while preparing rename; try again')
  }
  return current
}

/** Admit only provider-named references, then ask again against the admitted canonical snapshot. */
export async function prepareRenameReferences(owner: WorkspaceEntryOwner, move: WorkspacePathMove, prepare: PrepareRenameReferences) {
  const identity = owner.identity(), admitted = new Set<string>()
  let current = owner.snapshot(), admittedBytes = 0
  for (;;) {
    try {
      const planned = await prepare(current, move)
      const latest = assertCurrent(owner, identity, current)
      return { ...latest, files: planned.files }
    } catch (error) {
      if (!(error instanceof RenameReferenceFilesNeeded)) throw error
      assertCurrent(owner, identity, current)
      if (!error.paths.length || admitted.size + error.paths.length > 4096) throw new Error('The rename exceeds the referenced-file limit')
      for (const path of error.paths) {
        if (current.folders?.includes(path)) throw new Error('The rename reference is a directory, not a source file')
        if (admitted.has(path)) throw new Error('The referenced file could not be loaded for rename')
        admitted.add(path)
        await prepareWorkspaceEntryHistory(owner, { rootPath: current.rootPath, path })
        current = assertCurrent(owner, identity, current, path)
        const file = current.files[path]
        if (!file) throw new Error('The rename reference is not an editable source file')
        admittedBytes += file.contents.length * 2
        if (admittedBytes > 128 * 1024 * 1024) throw new Error('The rename exceeds the referenced-source memory limit')
      }
    }
  }
}
