import type {
  DocumentFileNavigationPolicy,
  PersistedRecentEntry,
  PersistedWorkspaceRecord
} from '../../../shared/workspace-persistence'
import type { EditorState } from '../editor/state'
import {
  createPersistedWorkspaceRecord,
  replacePersistedRecentEntry
} from './persistence-model'

export function createNoMainBrowsingWorkspaceRecord({
  state,
  folders
}: {
  state: EditorState
  folders?: string[]
}): PersistedWorkspaceRecord {
  return {
    ...createPersistedWorkspaceRecord({
      workspace: state.workspace,
      activeSourceFilePath: state.activeSourceFilePath,
      documentFileNavigationPolicy: state.documentFileNavigationPolicy,
      folders
    }),
    mainFilePath: null,
    activeSourceFilePath: null
  }
}

export function updateRecentDocumentFileNavigationPolicy({
  entries,
  rootPath,
  policy,
  updatedAt
}: {
  entries: PersistedRecentEntry[]
  rootPath: string
  policy: DocumentFileNavigationPolicy
  updatedAt: number
}): PersistedRecentEntry[] {
  const currentEntry = entries.find(
    (entry) => entry.kind === 'workspace' && entry.rootPath === rootPath
  )
  if (!currentEntry) return entries
  const {
    documentFileNavigationPolicy: _currentPolicy,
    ...entryWithoutPolicy
  } = currentEntry
  const shouldPersist =
    Boolean(policy.focusFilePath) || Object.keys(policy.visibilityOverrides).length > 0

  return replacePersistedRecentEntry(entries, currentEntry, {
    ...entryWithoutPolicy,
    ...(shouldPersist ? { documentFileNavigationPolicy: policy } : {}),
    updatedAt
  })
}
