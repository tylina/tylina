import {
  createWorkspacePathChild,
  createWorkspacePathKey,
  createWorkspacePathRelative,
  resolveWorkspacePathReference
} from '@tylina/editor-host/workspace-path'
import type {
  WorkspaceSidebarWorkspace
} from '../workspace/ui-model'

export interface WorkspaceAgentLinkNavigationEntry {
  path: string
  relativePath: string
  entryKind: 'file' | 'folder'
  canOpenAsSource: boolean
  canOpenAsMain: boolean
}

export type WorkspaceAgentLinkTarget =
  | {
      kind: 'external'
      href: string
    }
  | {
      kind: 'workspace-entry'
      entry: WorkspaceAgentLinkNavigationEntry
    }

export interface WorkspaceAgentLinkNavigation {
  workspaceRootPath: string
  runtimeRootPath: string | null
  entries: readonly WorkspaceAgentLinkNavigationEntry[]
  onLocateWorkspaceEntry(path: string): void
  onOpenWorkspaceSource(path: string): void
}

export function createWorkspaceAgentLinkNavigationEntries(
  workspaces: readonly WorkspaceSidebarWorkspace[]
): WorkspaceAgentLinkNavigationEntry[] {
  const workspace = workspaces.find((candidate) => candidate.isActive)
  return workspace?.treeItems.map((item) => ({
    path: item.path,
    relativePath: item.relativePath,
    entryKind: item.kind,
    canOpenAsSource: item.kind === 'file' && item.canOpenAsSource,
    canOpenAsMain: item.kind === 'file' && item.canOpenAsMain
  })) ?? []
}

export function resolveWorkspaceAgentLinkTarget({
  href,
  workspaceRootPath,
  runtimeRootPath,
  entries
}: {
  href: string
  workspaceRootPath: string
  runtimeRootPath: string | null
  entries: readonly WorkspaceAgentLinkNavigationEntry[]
}): WorkspaceAgentLinkTarget | null {
  if (!href || href.startsWith('#')) return null

  const externalHref = resolveExternalHref(href)
  if (externalHref) {
    return { kind: 'external', href: externalHref }
  }

  const workspacePath = resolveWorkspacePathReference({
    rootPath: workspaceRootPath,
    reference: href
  })
  const runtimePath = runtimeRootPath
    ? resolveWorkspacePathReference({
        rootPath: runtimeRootPath,
        reference: href
      })
    : null
  const runtimeRelativePath =
    runtimeRootPath && runtimePath
      ? createWorkspacePathRelative({
          rootPath: runtimeRootPath,
          path: runtimePath
        })
      : null
  const projectedRuntimePath =
    runtimeRelativePath
      ? createWorkspacePathChild({
          rootPath: workspaceRootPath,
          relativePath: runtimeRelativePath
        })
      : null
  const candidateKeys = new Set(
    [workspacePath, projectedRuntimePath]
      .filter((path): path is string => Boolean(path))
      .map(createWorkspacePathKey)
  )
  const entry = entries.find((candidate) =>
    candidateKeys.has(createWorkspacePathKey(candidate.path))
  )
  return entry ? { kind: 'workspace-entry', entry } : null
}

function resolveExternalHref(href: string): string | null {
  try {
    const url = new URL(href)
    return ['https:', 'http:', 'mailto:'].includes(url.protocol)
      ? url.href
      : null
  } catch {
    return null
  }
}
