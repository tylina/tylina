import {
  createWorkspacePathBasename,
  createWorkspacePathKey,
  createWorkspacePathRelative
} from '@tylina/editor-host/workspace-path'
import {
  isCanonicalVirtualWorkspaceRelativePath
} from '@tylina/editor-host/virtual-workspace-path'
import type {
  WorkspaceAgentWorkspaceEntryAttachment
} from '@tylina/editor-host/workspace-agent'
import type {
  WorkspaceSidebarFile,
  WorkspaceSidebarWorkspace
} from '../workspace/ui-model'

export type WorkspaceAgentDocumentContextRole = 'main' | 'active'
export type WorkspaceAgentDocumentState = 'blank' | 'content' | 'unknown'

export interface WorkspaceAgentDocumentContextEntry {
  attachment: WorkspaceAgentWorkspaceEntryAttachment
  name: string
  roles: WorkspaceAgentDocumentContextRole[]
}

export interface WorkspaceAgentDocumentContextIssue {
  role: 'main'
  path: string | null
  reason: 'not-configured' | 'unavailable'
}

export interface WorkspaceAgentDocumentContext {
  workspaceRootPath: string
  workspaceName: string
  documentState: WorkspaceAgentDocumentState
  entries: WorkspaceAgentDocumentContextEntry[]
  issues: WorkspaceAgentDocumentContextIssue[]
}

export function createWorkspaceAgentDocumentContext(
  workspaces: WorkspaceSidebarWorkspace[]
): WorkspaceAgentDocumentContext | null {
  const workspace = workspaces.find((candidate) => candidate.isActive)
  if (!workspace) return null

  const mainFile = workspace.files.find((file) => file.isMain)
  const activeFile = workspace.files.find((file) => file.isActive)
  const entries: WorkspaceAgentDocumentContextEntry[] = []
  appendContextFile(entries, mainFile, 'main')
  appendContextFile(entries, activeFile, 'active')

  const issues: WorkspaceAgentDocumentContextIssue[] = []
  if (!workspace.mainFilePath) {
    issues.push({ role: 'main', path: null, reason: 'not-configured' })
  } else if (!mainFile) {
    issues.push({
      role: 'main',
      path: createWorkspaceContextDisplayPath(
        workspace.rootPath,
        workspace.mainFilePath
      ),
      reason: 'unavailable'
    })
  }

  return {
    workspaceRootPath: workspace.rootPath,
    workspaceName: workspace.label,
    documentState: resolveDocumentState(mainFile ?? activeFile),
    entries,
    issues
  }
}

export function createWorkspaceAgentDocumentContextEntryKey(
  entry: WorkspaceAgentDocumentContextEntry
): string {
  return entry.attachment.path
}

export function areWorkspaceAgentDocumentContextsEquivalent(
  left: WorkspaceAgentDocumentContext | null,
  right: WorkspaceAgentDocumentContext | null
): boolean {
  if (left === right) return true
  if (!left || !right) return false
  if (
    createWorkspacePathKey(left.workspaceRootPath) !==
    createWorkspacePathKey(right.workspaceRootPath)
  ) {
    return false
  }
  return (
    left.entries.length === right.entries.length &&
    left.entries.every((entry, index) => {
      const candidate = right.entries[index]
      return Boolean(
        candidate &&
        candidate.attachment.path === entry.attachment.path &&
        candidate.attachment.entryKind === entry.attachment.entryKind &&
        candidate.roles.length === entry.roles.length &&
        candidate.roles.every((role, roleIndex) => role === entry.roles[roleIndex])
      )
    }) &&
    left.issues.length === right.issues.length &&
    left.issues.every((issue, index) => {
      const candidate = right.issues[index]
      return Boolean(
        candidate &&
        candidate.role === issue.role &&
        candidate.path === issue.path &&
        candidate.reason === issue.reason
      )
    })
  )
}

function appendContextFile(
  entries: WorkspaceAgentDocumentContextEntry[],
  file: WorkspaceSidebarFile | undefined,
  role: WorkspaceAgentDocumentContextRole
): void {
  if (!file || !isCanonicalVirtualWorkspaceRelativePath(file.relativePath)) return
  const existing = entries.find(
    (entry) => entry.attachment.path === file.relativePath
  )
  if (existing) {
    if (!existing.roles.includes(role)) existing.roles.push(role)
    return
  }
  entries.push({
    attachment: {
      kind: 'workspace-entry',
      path: file.relativePath,
      entryKind: 'file'
    },
    name: file.name,
    roles: [role]
  })
}

function resolveDocumentState(
  file: WorkspaceSidebarFile | undefined
): WorkspaceAgentDocumentState {
  const source = file?.searchContent
  if (source === undefined) return 'unknown'
  return source.trim().length === 0 ? 'blank' : 'content'
}

function createWorkspaceContextDisplayPath(
  rootPath: string,
  path: string
): string {
  const relativePath = createWorkspacePathRelative({ rootPath, path })
  return relativePath ||
    createWorkspacePathBasename(path) ||
    path
}
