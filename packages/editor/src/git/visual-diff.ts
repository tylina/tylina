import {
  createWorkspaceState,
  type WorkspaceResource,
  type WorkspaceState
} from '@tylina/document-intelligence'
import { imageMimeTypeForFileName } from '@tylina/editor-host/image-types'
import {
  createWorkspacePathChild,
  createWorkspacePathRelative
} from '@tylina/editor-host/workspace-path'
import type {
  WorkspaceGitSnapshotComparison,
  WorkspaceGitTreeSnapshot
} from '@tylina/editor-host/workspace-git'
import {
  loadWorkspaceVisualDiffComparison,
  type WorkspaceHistoryVisualDiffProvider,
  type WorkspaceHistoryVisualDiffResult
} from '../history/visual-diff'

export async function loadGitHistoryVisualDiff({
  provider,
  workspace,
  comparison,
  filePath
}: {
  provider: WorkspaceHistoryVisualDiffProvider
  workspace: WorkspaceState
  comparison: WorkspaceGitSnapshotComparison
  filePath: string
}): Promise<WorkspaceHistoryVisualDiffResult> {
  if (!filePath.endsWith('.typ')) {
    return { status: 'unavailable', reason: 'not-typst' }
  }
  const absoluteFilePath = createWorkspacePathChild({
    rootPath: workspace.rootPath,
    relativePath: filePath
  })
  const preferredMainFilePath = createWorkspacePathRelative({
    rootPath: workspace.rootPath,
    path: workspace.mainFilePath
  })
  const before = createGitPreviewWorkspace({
    baseWorkspace: workspace,
    snapshot: comparison.before,
    preferredMainFilePath,
    selectedFilePath: filePath,
    sourceRevision: 0
  })
  const after = createGitPreviewWorkspace({
    baseWorkspace: workspace,
    snapshot: comparison.after,
    preferredMainFilePath,
    selectedFilePath: filePath,
    sourceRevision: 1
  })
  const beforeSource = before?.files[absoluteFilePath]?.contents ?? ''
  const afterSource = after?.files[absoluteFilePath]?.contents ?? ''
  return loadWorkspaceVisualDiffComparison({
    provider,
    filePath: absoluteFilePath,
    before: {
      workspace: before,
      fileExists: before?.files[absoluteFilePath] !== undefined,
      source: beforeSource
    },
    after: {
      workspace: after,
      fileExists: after?.files[absoluteFilePath] !== undefined,
      source: afterSource
    }
  })
}

export function createGitPreviewWorkspace({
  baseWorkspace,
  snapshot,
  preferredMainFilePath,
  selectedFilePath,
  sourceRevision
}: {
  baseWorkspace: WorkspaceState
  snapshot: WorkspaceGitTreeSnapshot
  preferredMainFilePath: string | null
  selectedFilePath: string
  sourceRevision: number
}): WorkspaceState | null {
  const files: Record<string, string> = {}
  const resources: Record<string, WorkspaceResource> = {}
  const entryModes: Record<string, number> = {}
  for (const entry of snapshot.entries) {
    const path = createWorkspacePathChild({
      rootPath: baseWorkspace.rootPath,
      relativePath: entry.path
    })
    entryModes[path] = entry.mode
    if (entry.text !== undefined) {
      files[path] = entry.text
    } else if (entry.contentsBase64 !== undefined) {
      resources[path] = {
        path,
        kind: gitResourceKind(entry.path),
        contentsBase64: entry.contentsBase64
      }
    }
  }
  const relativeMain = resolveGitMainFilePath({
    files,
    rootPath: baseWorkspace.rootPath,
    preferredMainFilePath,
    selectedFilePath
  })
  if (!relativeMain) return null
  const mainFilePath = createWorkspacePathChild({
    rootPath: baseWorkspace.rootPath,
    relativePath: relativeMain
  })
  const state = createWorkspaceState({
    rootPath: baseWorkspace.rootPath,
    mainFilePath,
    rootAccess: 'memory',
    diskRevision: snapshot.oid ? `git:${snapshot.oid}` : 'git:empty',
    filePaths: [...Object.keys(files), ...Object.keys(resources)],
    files,
    resources,
    entryModes
  })
  return {
    ...state,
    ...(baseWorkspace.experimentalFeatures
      ? { experimentalFeatures: [...baseWorkspace.experimentalFeatures] }
      : {}),
    sourceRevision
  }
}

function resolveGitMainFilePath({
  files,
  rootPath,
  preferredMainFilePath,
  selectedFilePath
}: {
  files: Readonly<Record<string, string>>
  rootPath: string
  preferredMainFilePath: string | null
  selectedFilePath: string
}): string | null {
  const candidates = [preferredMainFilePath, selectedFilePath]
  for (const relativePath of candidates) {
    if (!relativePath) continue
    const path = createWorkspacePathChild({ rootPath, relativePath })
    if (Object.hasOwn(files, path)) return relativePath
  }
  const first = Object.keys(files)
    .sort((left, right) => left.localeCompare(right, 'en'))
    .find((path) => path.endsWith('.typ'))
  return first ? createWorkspacePathRelative({ rootPath, path: first }) : null
}

function gitResourceKind(path: string): WorkspaceResource['kind'] {
  if (imageMimeTypeForFileName(path)) return 'image'
  const extension = path.slice(path.lastIndexOf('.')).toLowerCase()
  if (extension === '.bib') return 'bibliography'
  if (['.csv', '.json', '.toml', '.yaml', '.yml'].includes(extension)) return 'data'
  if (['.otf', '.ttf', '.ttc', '.woff', '.woff2'].includes(extension)) return 'font'
  return 'other'
}
