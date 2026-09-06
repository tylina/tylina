import { useCallback, useMemo, useState } from 'react'
import type { SourceRange } from '@tylina/document-intelligence'

import type {
  WorkspaceAgentPromptAttachment,
  WorkspaceAgentSelectionAttachment
} from '@tylina/editor-host/workspace-agent'
import type {
  WorkspaceAgentSkillId
} from '@tylina/editor-host/workspace-agent-skills'
import type { EditorState } from '../editor/state'
import {
  createSourceSelectionForRange
} from '../editor/source-pane'
import type {
  WorkspaceAgentAutomaticContext
} from './automatic-context'
import {
  createWorkspaceAgentSourceContextPath,
  MAX_WORKSPACE_AGENT_SOURCE_CONTEXT_LENGTH,
  workspaceAgentLineNumberAtOffset
} from './source-context'

export interface WorkspaceAgentOpenRequest {
  id: number
  toggle?: boolean
  attachment: WorkspaceAgentPromptAttachment | null
  skillId: WorkspaceAgentSkillId | null
}

export function useWorkspaceAgentSelectionBridge({
  workspace,
  selectedSourceRange
}: {
  workspace: EditorState['workspace']
  selectedSourceRange: SourceRange | null
}): {
  sourceSelection: { start: number; end: number } | null
  selectedSourceText: string | null
  context: WorkspaceAgentSelectionAttachment | null
  automaticContext: WorkspaceAgentAutomaticContext | null
  openRequest: WorkspaceAgentOpenRequest
  requestOpen(): void
  requestToggle(): void
  requestOpenWithSelection(skillId?: WorkspaceAgentSkillId): void
  requestOpenWithAttachment(
    attachment: WorkspaceAgentPromptAttachment,
    skillId?: WorkspaceAgentSkillId
  ): void
} {
  const projection = useMemo(() => {
    const filePath = selectedSourceRange?.filePath ?? null
    const source = filePath ? workspace.files[filePath]?.contents : undefined
    if (!filePath || source === undefined) {
      return {
        sourceSelection: null,
        selectedSourceText: null,
        context: null,
        automaticContext: null
      }
    }
    const sourceSelection = createSourceSelectionForRange({
      source,
      mainFilePath: filePath,
      selectedSourceRange
    })
    const selectedSourceText = sourceSelection &&
      sourceSelection.start !== sourceSelection.end
      ? source.slice(sourceSelection.start, sourceSelection.end)
      : null
    const context = sourceSelection
      ? createWorkspaceAgentSelectionContext({
          workspaceRootPath: workspace.rootPath,
          filePath,
          source,
          startOffset: sourceSelection.start,
          endOffset: sourceSelection.end
        })
      : null
    return {
      sourceSelection,
      selectedSourceText,
      context,
      automaticContext: context && sourceSelection
        ? {
            key: `selection:${workspace.sourceRevision}:${filePath}:${
              sourceSelection.start
            }-${sourceSelection.end}`,
            attachment: context
          }
        : null
    }
  }, [
    selectedSourceRange,
    workspace.files,
    workspace.rootPath,
    workspace.sourceRevision
  ])
  const [openRequest, setOpenRequest] =
    useState<WorkspaceAgentOpenRequest>({
      id: 0,
      attachment: null,
      skillId: null
    })
  const requestOpen = useCallback(() => {
    setOpenRequest((current) => ({
      id: current.id + 1,
      attachment: null,
      skillId: null
    }))
  }, [])
  const requestToggle = useCallback(() => {
    setOpenRequest((current) => ({ id: current.id + 1, toggle: true, attachment: null, skillId: null }))
  }, [])
  const requestOpenWithSelection = useCallback((
    skillId?: WorkspaceAgentSkillId
  ) => {
    setOpenRequest((current) => ({
      id: current.id + 1,
      attachment: projection.context,
      skillId: skillId ?? null
    }))
  }, [projection.context])
  const requestOpenWithAttachment = useCallback((
    attachment: WorkspaceAgentPromptAttachment,
    skillId?: WorkspaceAgentSkillId
  ) => {
    setOpenRequest((current) => ({
      id: current.id + 1,
      attachment,
      skillId: skillId ?? null
    }))
  }, [])
  return {
    ...projection,
    openRequest,
    requestOpen,
    requestToggle,
    requestOpenWithSelection,
    requestOpenWithAttachment
  }
}

export function createWorkspaceAgentSelectionContext({
  workspaceRootPath,
  filePath,
  source,
  startOffset,
  endOffset
}: {
  workspaceRootPath: string
  filePath: string
  source: string
  startOffset: number
  endOffset: number
}): WorkspaceAgentSelectionAttachment | null {
  if (
    !Number.isSafeInteger(startOffset) ||
    !Number.isSafeInteger(endOffset) ||
    startOffset < 0 ||
    endOffset <= startOffset ||
    endOffset > source.length
  ) {
    return null
  }
  const selectedSource = source.slice(startOffset, endOffset)
  if (
    selectedSource.length === 0 ||
    selectedSource.length > MAX_WORKSPACE_AGENT_SOURCE_CONTEXT_LENGTH
  ) {
    return null
  }
  return {
    kind: 'selection',
    filePath: createWorkspaceAgentSourceContextPath({
      workspaceRootPath,
      filePath
    }),
    startLine: workspaceAgentLineNumberAtOffset(source, startOffset),
    endLine: workspaceAgentLineNumberAtOffset(source, endOffset - 1),
    source: selectedSource
  }
}
