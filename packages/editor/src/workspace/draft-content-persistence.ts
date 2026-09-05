import type {
  PersistedWorkspaceRecord
} from '@tylina/editor-host/workspace-persistence'
import type { EditorState } from '../editor/state'
import { isWorkspaceContentDirty } from './durability-model'
import { createPersistedWorkspaceRecord } from './persistence-model'

export interface DraftContentPersistenceGate {
  setConflictState(rootPath: string, conflicted: boolean): void
  observeMainFileMissing(rootPath: string): void
  observeMainFileRestored(rootPath: string): void
  observeDiskRefresh(options: {
    rootPath: string
    conflicts: readonly string[]
    current: PersistedWorkspaceRecord
    disk: PersistedWorkspaceRecord
  }): void
  canPersist(options: {
    rootPath: string
    current: PersistedWorkspaceRecord | null
    disk: PersistedWorkspaceRecord | null
  }): boolean
}

export function createDraftContentPersistenceGate(): DraftContentPersistenceGate {
  const conflictRoots = new Set<string>()
  const missingRoots = new Set<string>()

  return {
    setConflictState(rootPath, conflicted) {
      if (conflicted) conflictRoots.add(rootPath)
      else conflictRoots.delete(rootPath)
    },
    observeMainFileMissing(rootPath) {
      missingRoots.add(rootPath)
    },
    observeMainFileRestored(rootPath) {
      missingRoots.delete(rootPath)
    },
    observeDiskRefresh({ rootPath, conflicts, current, disk }) {
      missingRoots.delete(rootPath)
      if (conflicts.length > 0) {
        conflictRoots.add(rootPath)
      } else if (!isWorkspaceContentDirty({ current, baseline: disk })) {
        conflictRoots.delete(rootPath)
      }
    },
    canPersist({ rootPath, current, disk }) {
      if (missingRoots.has(rootPath)) return false
      if (!conflictRoots.has(rootPath)) return true
      if (
        current &&
        disk?.rootPath === rootPath &&
        !isWorkspaceContentDirty({ current, baseline: disk })
      ) {
        conflictRoots.delete(rootPath)
        return true
      }
      return false
    }
  }
}

export function resolveDraftPersistenceRecord({
  rootPath,
  browsingWorkspace,
  state,
  folders
}: {
  rootPath: string
  browsingWorkspace: PersistedWorkspaceRecord | null
  state: EditorState
  folders: readonly string[]
}): PersistedWorkspaceRecord | null {
  if (browsingWorkspace?.rootPath === rootPath) return browsingWorkspace
  return state.workspace.rootPath === rootPath
    ? createPersistedWorkspaceRecord({
        workspace: state.workspace,
        activeSourceFilePath: state.activeSourceFilePath,
        documentFileNavigationPolicy: state.documentFileNavigationPolicy,
        folders: [...folders]
      })
    : null
}
