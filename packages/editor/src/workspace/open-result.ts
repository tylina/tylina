import type {
  PersistedWorkspaceOpenResult,
  PersistedWorkspaceRecord
} from '@tylina/editor-host/workspace-persistence'
import {
  createPersistedDraftWorkspaceRootPath,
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
  const draftId = createDraftIdFromTimestamp(now)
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
  now
}: {
  workspace: PersistedWorkspaceRecord
  filePath: string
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
      mainFilePath: filePath,
      label: createPathBasename(workspace.rootPath),
      updatedAt: now
    }
  }
}

export function createPathBasename(path: string): string {
  return createWorkspacePathBasename(path) || path
}

export function createDraftIdFromTimestamp(timestamp: number): string {
  const date = new Date(timestamp)
  const pad = (value: number): string => String(value).padStart(2, '0')

  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(
    date.getHours()
  )}${pad(date.getMinutes())}${pad(date.getSeconds())}`
}
