import { mkdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

import { readPersistedDraftWorkspaceId } from '@tylina/editor-host/virtual-workspace-path'

export function resolveWorkspaceRuntimeCwd(
  candidate: unknown,
  fallback: string,
  draftsDirPath?: string
): string {
  if (typeof candidate !== 'string' || candidate.length === 0 || candidate.length > 8192) {
    return fallback
  }
  const draftId = readPersistedDraftWorkspaceId(candidate)
  if (draftId) {
    if (!draftsDirPath) return fallback
    const draftDirectoryPath = join(draftsDirPath, draftId)
    try {
      mkdirSync(draftDirectoryPath, { recursive: true })
      return statSync(draftDirectoryPath).isDirectory() ? draftDirectoryPath : fallback
    } catch {
      return fallback
    }
  }
  try {
    return statSync(candidate).isDirectory() ? candidate : fallback
  } catch {
    return fallback
  }
}
