import {
  MAX_WORKSPACE_AGENT_PROMPT_ATTACHMENTS,
  type WorkspaceAgentPromptAttachment
} from '@tylina/editor-host/workspace-agent'
import {
  createWorkspacePathKey
} from '@tylina/editor-host/workspace-path'
import {
  parseWorkspaceInternalDragData,
  TYLINA_WORKSPACE_ENTRY_DRAG_TYPE
} from '../workspace/file-tree-model'

export type WorkspaceAgentAttachmentDropResult =
  | {
      status: 'resolved'
      attachment: WorkspaceAgentPromptAttachment
    }
  | { status: 'invalid' | 'wrong-workspace' }

export interface WorkspaceAgentAttachmentCandidate {
  name: string
  path: string
  entryKind: 'file' | 'folder'
}

export function resolveWorkspaceAgentAttachmentDrop({
  data,
  workspaceRootPath
}: {
  data: string
  workspaceRootPath: string
}): WorkspaceAgentAttachmentDropResult {
  const payload = parseWorkspaceInternalDragData(data)
  if (!payload) return { status: 'invalid' }
  if (
    createWorkspacePathKey(payload.rootPath) !==
    createWorkspacePathKey(workspaceRootPath)
  ) {
    return { status: 'wrong-workspace' }
  }
  return {
    status: 'resolved',
    attachment: {
      kind: 'workspace-entry',
      path: payload.relativePath,
      entryKind: payload.kind
    }
  }
}

export function appendWorkspaceAgentPromptAttachment(
  attachments: WorkspaceAgentPromptAttachment[],
  attachment: WorkspaceAgentPromptAttachment
): WorkspaceAgentPromptAttachment[] {
  const matchingIndex = attachments.findIndex((candidate) =>
    isSameWorkspaceAgentAttachment(candidate, attachment)
  )
  if (matchingIndex >= 0) {
    if (attachment.kind === 'workspace-entry') return attachments
    return attachments.map((candidate, index) =>
      index === matchingIndex ? attachment : candidate
    )
  }
  if (attachments.length >= MAX_WORKSPACE_AGENT_PROMPT_ATTACHMENTS) {
    return attachments
  }
  return [...attachments, attachment]
}

export function mergeWorkspaceAgentPromptAttachments(
  preferred: WorkspaceAgentPromptAttachment[],
  additional: WorkspaceAgentPromptAttachment[]
): WorkspaceAgentPromptAttachment[] {
  return additional.reduce(
    appendWorkspaceAgentPromptAttachment,
    preferred
  )
}

export function isWorkspaceAgentAttachmentDrag(
  types: Iterable<string>
): boolean {
  for (const type of types) {
    if (type === TYLINA_WORKSPACE_ENTRY_DRAG_TYPE) return true
  }
  return false
}

export function filterWorkspaceAgentAttachmentCandidates(
  candidates: WorkspaceAgentAttachmentCandidate[],
  query: string,
  limit = Number.POSITIVE_INFINITY
): WorkspaceAgentAttachmentCandidate[] {
  const normalizedQuery = query.trim().toLocaleLowerCase()
  const maxResults = Math.max(0, Math.floor(limit))
  if (maxResults === 0) return []
  if (!normalizedQuery && maxResults >= candidates.length) return candidates
  const results: WorkspaceAgentAttachmentCandidate[] = []
  for (const candidate of candidates) {
    if (
      normalizedQuery &&
      !candidate.name.toLocaleLowerCase().includes(normalizedQuery) &&
      !candidate.path.toLocaleLowerCase().includes(normalizedQuery)
    ) {
      continue
    }
    results.push(candidate)
    if (results.length >= maxResults) break
  }
  return results
}

export function isSameWorkspaceAgentAttachment(
  left: WorkspaceAgentPromptAttachment,
  right: WorkspaceAgentPromptAttachment
): boolean {
  if (left.kind !== right.kind) return false
  if (left.kind === 'workspace-entry' && right.kind === 'workspace-entry') {
    return left.entryKind === right.entryKind && left.path === right.path
  }
  if (left.kind === 'selection' && right.kind === 'selection') {
    return left.filePath === right.filePath &&
      left.startLine === right.startLine &&
      left.endLine === right.endLine
  }
  if (left.kind === 'semantic-node' && right.kind === 'semantic-node') {
    return left.filePath === right.filePath &&
      left.nodeId === right.nodeId
  }
  return left.kind === 'insertion-point' &&
    right.kind === 'insertion-point' &&
    left.filePath === right.filePath &&
    left.line === right.line &&
    left.column === right.column
}
