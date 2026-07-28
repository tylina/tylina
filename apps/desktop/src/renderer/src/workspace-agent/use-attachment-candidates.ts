import { useMemo } from 'react'

import type { WorkspaceSidebarWorkspace } from '../workspace/ui-model'
import type { WorkspaceAgentAttachmentCandidate } from './attachments'
import {
  createWorkspaceAgentDocumentContext,
  type WorkspaceAgentDocumentContext
} from './document-context-model'

export interface WorkspaceAgentWorkspaceContext {
  attachmentCandidates: WorkspaceAgentAttachmentCandidate[]
  documentContext: WorkspaceAgentDocumentContext | null
}

export function useWorkspaceAgentWorkspaceContext(
  workspaces: WorkspaceSidebarWorkspace[]
): WorkspaceAgentWorkspaceContext {
  return useMemo(() => ({
    attachmentCandidates: createAttachmentCandidates(workspaces),
    documentContext: createWorkspaceAgentDocumentContext(workspaces)
  }), [workspaces])
}

function createAttachmentCandidates(
  workspaces: WorkspaceSidebarWorkspace[]
): WorkspaceAgentAttachmentCandidate[] {
  return workspaces.find((workspace) => workspace.isActive)
    ?.treeItems.map((item) => ({
      name: item.name,
      path: item.relativePath,
      entryKind: item.kind
    })) ?? []
}
