import type { CanonicalFileOwner } from '@tylina/agent-tools/canonical-files'
import type {
  PersistedWorkspaceRecord, WorkspaceDeleteEntryRequest, WorkspaceMoveEntryRequest,
  WorkspacePathMove, WorkspaceRenameEntryRequest
} from '@tylina/editor-host/workspace-persistence'
import {
  createWorkspacePathBasename, createWorkspacePathChild, createWorkspacePathParent,
  isWorkspacePathAtOrInside, isWorkspacePathDescendant
} from '@tylina/editor-host/workspace-path'
import { removeDeletedWorkspacePathFromRecord } from './persistence-model'
import { remapPersistedWorkspaceRecordPaths } from './path-move'
import { isLoadedWorkspaceFile, prepareWorkspaceEntryHistory } from './workspace-entry-history'
import { isWorkspaceContentDirty } from './durability-model'
import type { PrepareRenameReferences } from './use-rename-references'

export interface WorkspaceEntryOwner extends CanonicalFileOwner {
  applyEntrySnapshot(next: PersistedWorkspaceRecord, move?: WorkspacePathMove): void
}
export type DirectoryEntryAction = { kind: 'rename'; request: WorkspaceRenameEntryRequest }
  | { kind: 'move'; request: WorkspaceMoveEntryRequest } | { kind: 'delete'; request: WorkspaceDeleteEntryRequest }

/** Directory changes enter canonical Undo before normal guarded persistence touches the disk. */
export function createDirectoryEntryAction(owner: WorkspaceEntryOwner, prepareReferences?: PrepareRenameReferences) {
  return async (action: DirectoryEntryAction): Promise<(() => Promise<boolean>) | undefined> => {
    const { request } = action, before = owner.snapshot(), identity = owner.identity()
    if (before.rootPath !== request.rootPath) throw new Error('The workspace is no longer open')
    const directory = before.folders?.includes(request.path)
    if (!directory && (action.kind === 'delete' || !prepareReferences)) return undefined
    if (!isWorkspacePathDescendant(request.path, before.rootPath)) throw new Error('The workspace root cannot be changed here')
    await prepareWorkspaceEntryHistory(owner, request)
    if (owner.identity() !== identity || owner.snapshot().rootPath !== request.rootPath) throw new Error('The workspace is no longer open')
    if (!owner.canEdit()) throw new Error('Finish the current composition or source draft before changing a folder')
    const current = owner.snapshot()
    if (directory ? !current.folders?.includes(request.path) : !isLoadedWorkspaceFile(current, request.path)) throw new Error('The selected entry no longer exists')
    const allPaths = [...new Set([...(current.filePaths ?? []), ...Object.keys(current.files), ...Object.keys(current.resources)])]
    if (allPaths.some(path => isWorkspacePathAtOrInside(path, request.path) && !isLoadedWorkspaceFile(current, path))) {
      throw new Error('The folder changed while preparing Undo; try again')
    }
    let next: PersistedWorkspaceRecord, move: WorkspacePathMove | undefined
    if (action.kind === 'delete') {
      next = removeDeletedWorkspacePathFromRecord({ current, nextDisk: current, deletedPath: request.path })
      next.folders = current.folders?.filter(path => !isWorkspacePathAtOrInside(path, request.path))
    } else {
      const parent = action.kind === 'rename' ? createWorkspacePathParent(request.path) : action.request.targetParentPath
      if (parent !== current.rootPath && !current.folders?.includes(parent)) throw new Error('The destination folder no longer exists')
      const destination = createWorkspacePathChild({ rootPath: parent,
        relativePath: action.kind === 'rename' ? action.request.name : createWorkspacePathBasename(request.path) })
      if (createWorkspacePathParent(destination) !== parent) throw new Error('Enter a single folder name')
      if (destination === request.path) return async () => true
      if (isWorkspacePathAtOrInside(destination, request.path)) throw new Error('A folder cannot be moved inside itself')
      if ([...allPaths, ...(current.folders ?? [])].some(path => isWorkspacePathAtOrInside(path, destination))) {
        throw new Error('A file or folder already has that name')
      }
      move = { fromPath: request.path, toPath: destination }
      const planned = prepareReferences ? await prepareReferences(current, move) : current
      const latest = owner.snapshot()
      const latestPaths = new Set(latest.filePaths ?? Object.keys(latest.files))
      const plannedPaths = new Set(current.filePaths ?? Object.keys(current.files))
      if (owner.identity() !== identity || !owner.canEdit() || latest.mainFilePath !== current.mainFilePath ||
        latest.diskRevision !== current.diskRevision || latestPaths.size !== plannedPaths.size ||
        [...latestPaths].some(path => !plannedPaths.has(path)) || isWorkspaceContentDirty({ current: latest, baseline: current })) {
        throw new Error('The workspace changed while preparing rename; try again')
      }
      next = remapPersistedWorkspaceRecordPaths({ ...latest, files: planned.files }, move)
    }
    owner.applyEntrySnapshot(next, move)
    // The entry queue must release before persistence joins that same queue.
    return () => owner.persist()
  }
}
