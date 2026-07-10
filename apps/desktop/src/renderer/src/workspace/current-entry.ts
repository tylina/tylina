import type { PersistedRecentEntry } from '../../../shared/workspace-persistence'

export interface ActiveWorkspaceIdentity {
  rootPath: string | undefined
  mainFilePath: string | null | undefined
}

export function isPersistedRecentEntryActive(
  entry: PersistedRecentEntry,
  identity: ActiveWorkspaceIdentity
): boolean {
  if (entry.kind === 'file') {
    return (
      Boolean(identity.mainFilePath) &&
      entry.rootPath === identity.mainFilePath &&
      entry.mainFilePath === identity.mainFilePath
    )
  }

  return entry.rootPath === identity.rootPath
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

  if (isUntitledDraftRootPath(identity.rootPath)) {
    return createDefaultDraftTitle(locale)
  }

  const fallbackPath = identity.mainFilePath ?? identity.rootPath
  return fallbackPath ? basename(fallbackPath) || 'Untitled' : 'Untitled'
}

export function createRecentEntryTitle(entry: PersistedRecentEntry, locale: string): string {
  return entry.kind === 'untitled' && entry.label === 'Untitled'
    ? createDefaultDraftTitle(locale)
    : entry.label
}

export function createDefaultDraftTitle(locale: string): string {
  return locale.toLowerCase().startsWith('zh') ? '未命名' : 'Untitled'
}

function isUntitledDraftRootPath(rootPath: string | undefined): boolean {
  const normalizedRootPath = normalizePath(rootPath ?? '')
  return normalizedRootPath === '/untitled' || normalizedRootPath.startsWith('/drafts/')
}

function basename(path: string): string {
  const normalizedPath = normalizePath(path)
  const segments = normalizedPath.split('/').filter(Boolean)
  return segments.at(-1) ?? normalizedPath
}

function normalizePath(path: string): string {
  return path.replace(/\\/gu, '/').replace(/\/+$/u, '') || '/'
}
