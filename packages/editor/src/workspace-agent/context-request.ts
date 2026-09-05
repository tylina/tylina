import { useEffect, useRef } from 'react'

import { createWorkspacePathKey } from '@tylina/editor-host/workspace-path'
import type {
  WorkspaceAgentPromptAttachment
} from '@tylina/editor-host/workspace-agent'
import type {
  WorkspaceAgentSkillId
} from '@tylina/editor-host/workspace-agent-skills'
import { useI18n } from '../app/locale'
import { getWorkspaceAgentSkill } from './skill-catalog'
import type {
  WorkspaceAgentConversationState
} from './session-state'

export interface WorkspaceAgentContextRequest {
  id: number
  workspaceRootPath: string
  attachment: WorkspaceAgentPromptAttachment
  skillId?: WorkspaceAgentSkillId | null
}

export function useWorkspaceAgentContextRequest({
  activeSessionId,
  contextRequest,
  sessionWorkspaceRootPath,
  appendPromptAttachment,
  updateActiveSession,
  setLocalError,
  focusPrompt
}: {
  activeSessionId: string | null
  contextRequest?: WorkspaceAgentContextRequest | null
  sessionWorkspaceRootPath: string
  appendPromptAttachment(attachment: WorkspaceAgentPromptAttachment): void
  updateActiveSession(
    update: (
      session: WorkspaceAgentConversationState
    ) => WorkspaceAgentConversationState
  ): void
  setLocalError(error: string | null): void
  focusPrompt(): void
}): void {
  const { t } = useI18n()
  const previousContextRequestRef = useRef(0)

  useEffect(() => {
    if (
      !activeSessionId ||
      !contextRequest ||
      contextRequest.id === previousContextRequestRef.current
    ) {
      return
    }
    previousContextRequestRef.current = contextRequest.id
    if (
      createWorkspacePathKey(contextRequest.workspaceRootPath) !==
      createWorkspacePathKey(sessionWorkspaceRootPath)
    ) {
      setLocalError(t('agent.attachmentWrongWorkspace'))
      return
    }
    appendPromptAttachment(contextRequest.attachment)
    if (contextRequest.skillId) {
      const skillId = contextRequest.skillId
      updateActiveSession((session) => ({
        ...session,
        promptSkillId: skillId,
        prompt: session.prompt.trim().length === 0
          ? t(getWorkspaceAgentSkill(skillId).promptKey)
          : session.prompt
      }))
    }
    setLocalError(null)
    focusPrompt()
  }, [
    activeSessionId,
    appendPromptAttachment,
    contextRequest,
    focusPrompt,
    sessionWorkspaceRootPath,
    setLocalError,
    t,
    updateActiveSession
  ])
}
