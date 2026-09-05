import { useMemo } from 'react'

import type {
  WorkspaceSidebarWorkspace
} from '../workspace/ui-model'
import type {
  WorkspaceAgentAutomaticContext
} from './automatic-context'
import {
  createWorkspaceAgentLinkNavigationEntries
} from './link-navigation'
import { useWorkspaceAgentWorkspaceContext } from './use-attachment-candidates'

export function useWorkspaceAgentAppContext({
  workspaces,
  selectionContext,
  semanticNodeContext
}: {
  workspaces: WorkspaceSidebarWorkspace[]
  selectionContext: WorkspaceAgentAutomaticContext | null
  semanticNodeContext: WorkspaceAgentAutomaticContext | null
}) {
  const workspaceContext = useWorkspaceAgentWorkspaceContext(workspaces)
  const linkNavigationEntries = useMemo(
    () => createWorkspaceAgentLinkNavigationEntries(workspaces),
    [workspaces]
  )
  return {
    ...workspaceContext,
    linkNavigationEntries,
    automaticContext: semanticNodeContext ?? selectionContext
  }
}
