import type {
  DocumentFileNavigationPolicy,
  PersistedRecentEntry,
  PersistedWorkspaceRecord
} from '@tylina/editor-host/workspace-persistence'
import {
  normalizeDocumentFileNavigationPolicy,
  toggleDocumentFileFocusPolicy,
  toggleDocumentFileInvisiblePolicy,
  type EditorState
} from '../editor/state'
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

export function togglePersistedDocumentFileNavigationPolicy({
  workspace,
  filePath,
  kind
}: {
  workspace: PersistedWorkspaceRecord
  filePath: string
  kind: 'invisible' | 'focus'
}): DocumentFileNavigationPolicy | null {
  const filePaths = workspace.filePaths ?? Object.keys(workspace.files)
  if (!filePath.endsWith('.typ') || !filePaths.includes(filePath)) return null

  const policy = normalizeDocumentFileNavigationPolicy({
    policy: workspace.documentFileNavigationPolicy,
    filePaths
  })
  return kind === 'invisible'
    ? toggleDocumentFileInvisiblePolicy(policy, filePath)
    : toggleDocumentFileFocusPolicy(policy, filePath)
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
