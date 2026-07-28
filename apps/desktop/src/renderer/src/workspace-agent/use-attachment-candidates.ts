import { useMemo } from 'react'

import type { WorkspaceSidebarWorkspace } from '../workspace/ui-model'
import type { WorkspaceAgentAttachmentCandidate } from './attachments'

export function useWorkspaceAgentAttachmentCandidates(
  workspaces: WorkspaceSidebarWorkspace[]
): WorkspaceAgentAttachmentCandidate[] {
  return useMemo(() => (
    workspaces.find((workspace) => workspace.isActive)
      ?.treeItems.map((item) => ({
        name: item.name,
        path: item.relativePath,
        entryKind: item.kind
      })) ?? []
  ), [workspaces])
}
