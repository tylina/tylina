import type { PersistedRecentEntry } from '@tylina/editor-host/workspace-persistence'
import { isVirtualWorkspaceRootPath } from '@tylina/editor-host/virtual-workspace-path'
import { createWorkspacePathBasename } from '@tylina/editor-host/workspace-path'
import type { DocumentInteractionScope } from '../editor/types'
import type { EditorState } from '../editor/state'
import type { WorkspaceSidebarRecentEntry } from './ui-model'

export interface ActiveWorkspaceIdentity {
  kind: PersistedRecentEntry['kind']
  rootPath: string | undefined
  mainFilePath: string | null | undefined
}

export function createPersistedRecentEntryId(entry: Pick<PersistedRecentEntry, 'kind' | 'rootPath' | 'mainFilePath'>): string {
  return entry.kind === 'file'
    ? `${entry.kind}:${entry.rootPath}:${entry.mainFilePath}`
    : `${entry.kind}:${entry.rootPath}`
}

export function isPersistedRecentEntryActive(
  entry: PersistedRecentEntry,
  identity: ActiveWorkspaceIdentity
): boolean {
  if (entry.kind !== identity.kind) {
    return false
  }

  if (entry.kind === 'file') {
    return (
      Boolean(identity.mainFilePath) &&
      entry.rootPath === identity.mainFilePath &&
      entry.mainFilePath === identity.mainFilePath
    )
  }

  return entry.rootPath === identity.rootPath
}

export function resolveActiveRecentEntryKind({
  rootPath,
  documentInteractionScope,
  isBrowsingWorkspace
}: {
  rootPath: string
  documentInteractionScope: DocumentInteractionScope
  isBrowsingWorkspace: boolean
}): PersistedRecentEntry['kind'] {
  if (isVirtualWorkspaceRootPath(rootPath)) {
    return 'untitled'
  }
  if (isBrowsingWorkspace || documentInteractionScope === 'workspace') {
    return 'workspace'
  }

  return 'file'
}

export function createActiveWorkspaceTitle({
  recentEntries,
  identity,
  locale
}: {
  recentEntries: PersistedRecentEntry[]
  identity: ActiveWorkspaceIdentity
  locale: string
}): string {
  const activeEntry = recentEntries.find((entry) =>
    isPersistedRecentEntryActive(entry, identity)
  )
  if (activeEntry) {
    return createRecentEntryTitle(activeEntry, locale)
  }

  if (isVirtualWorkspaceRootPath(identity.rootPath ?? '')) {
    return createDefaultDraftTitle(locale)
  }

  const fallbackPath = identity.mainFilePath ?? identity.rootPath
  return fallbackPath
    ? createWorkspacePathBasename(fallbackPath) || 'Untitled'
    : 'Untitled'
}

export function createRecentEntryTitle(entry: PersistedRecentEntry, locale: string): string {
  return entry.kind === 'untitled' && entry.label === 'Untitled'
    ? createDefaultDraftTitle(locale)
    : entry.label
}

export function createDefaultDraftTitle(locale: string): string {
  return locale.toLowerCase().startsWith('zh') ? '未命名' : 'Untitled'
}

export function isActiveRecentEntryForEditorState(
  entry: WorkspaceSidebarRecentEntry,
  state: EditorState
): boolean {
  if (entry.kind === 'file') {
    return state.workspace.mainFilePath === entry.mainFilePath
  }
  return state.workspace.rootPath === entry.rootPath
}
