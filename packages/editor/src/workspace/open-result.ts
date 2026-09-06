import type {
  PersistedRecentEntry,
  PersistedWorkspaceOpenResult,
  PersistedWorkspaceRecord
} from '@tylina/editor-host/workspace-persistence'
import {
  createPersistedDraftWorkspaceRootPath,
  createDraftWorkspaceId,
  createVirtualWorkspacePath
} from '@tylina/editor-host/virtual-workspace-path'
import { createWorkspacePathBasename } from '@tylina/editor-host/workspace-path'

export function createDraftWorkspaceOpenResult({
  source,
  now
}: {
  source: string
  now: number
}): PersistedWorkspaceOpenResult {
  const draftId = createDraftWorkspaceId(now)
  const rootPath = createPersistedDraftWorkspaceRootPath(draftId)
  const mainFilePath = createVirtualWorkspacePath({
    rootPath,
    relativePath: 'main.typ'
  })

  return {
    workspace: {
      rootPath,
      mainFilePath,
      activeSourceFilePath: mainFilePath,
      files: {
        [mainFilePath]: {
          path: mainFilePath,
          contents: source
        }
      },
      resources: {}
    },
    recentEntry: {
      kind: 'untitled',
      rootPath,
      mainFilePath,
      label: 'Untitled',
      contentSummary: null,
      updatedAt: now
    }
  }
}

export function isBrowsingWorkspaceOpenResult(
  result: PersistedWorkspaceOpenResult
): result is PersistedWorkspaceOpenResult & {
  workspace: PersistedWorkspaceRecord & { mainFilePath: null; activeSourceFilePath: null }
} {
  return result.recentEntry.kind === 'workspace' && result.workspace.mainFilePath === null
}

export function createWorkspaceMainFileOpenResult({
  workspace,
  filePath,
  recentEntries = [],
  now
}: {
  workspace: PersistedWorkspaceRecord
  filePath: string
  recentEntries?: readonly PersistedRecentEntry[]
  now: number
}): PersistedWorkspaceOpenResult {
  return {
    workspace: {
      ...workspace,
      mainFilePath: filePath,
      activeSourceFilePath: filePath
    },
    recentEntry: {
      kind: 'workspace',
      rootPath: workspace.rootPath,
      label: createPathBasename(workspace.rootPath),
      ...recentEntries.find((entry) => entry.kind === 'workspace' && entry.rootPath === workspace.rootPath),
      mainFilePath: filePath,
      updatedAt: now
    }
  }
}

export function createPathBasename(path: string): string {
  return createWorkspacePathBasename(path) || path
}
