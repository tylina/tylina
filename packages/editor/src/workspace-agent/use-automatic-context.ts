import {
  useCallback,
  useEffect,
  useMemo
} from 'react'

import type {
  WorkspaceAgentPromptAttachment
} from '@tylina/editor-host/workspace-agent'
import {
  isSameWorkspaceAgentAttachment,
  mergeWorkspaceAgentPromptAttachments
} from './attachments'
import {
  createWorkspaceAgentAutomaticContextState,
  dismissWorkspaceAgentAutomaticContext,
  reconcileWorkspaceAgentAutomaticContext,
  resolveWorkspaceAgentAutomaticAttachment,
  type WorkspaceAgentAutomaticContext,
  type WorkspaceAgentAutomaticContextState
} from './automatic-context'
import type {
  WorkspaceAgentConversationState
} from './session-state'

export function useWorkspaceAgentAutomaticPromptContext({
  activeSessionId,
  enabled,
  context,
  state,
  promptAttachments,
  updateActiveSession
}: {
  activeSessionId: string | null
  enabled: boolean
  context?: WorkspaceAgentAutomaticContext | null
  state?: WorkspaceAgentAutomaticContextState
  promptAttachments: WorkspaceAgentPromptAttachment[]
  updateActiveSession(
    update: (
      session: WorkspaceAgentConversationState
    ) => WorkspaceAgentConversationState
  ): void
}): {
  promptAttachments: WorkspaceAgentPromptAttachment[]
  dismiss(): void
  remove(attachment: WorkspaceAgentPromptAttachment): void
} {
  const sessionContext = activeSessionId && enabled ? context : null
  const automaticAttachment = resolveWorkspaceAgentAutomaticAttachment(
    state ?? createWorkspaceAgentAutomaticContextState(),
    sessionContext
  )
  const visiblePromptAttachments = useMemo(
    () => automaticAttachment
      ? mergeWorkspaceAgentPromptAttachments(
          [automaticAttachment],
          promptAttachments
        )
      : promptAttachments,
    [automaticAttachment, promptAttachments]
  )
  useEffect(() => {
    if (!activeSessionId || !state?.dismissedKey) return
    updateActiveSession((session) => {
      const nextState = reconcileWorkspaceAgentAutomaticContext(
        session.automaticContextState,
        sessionContext
      )
      return nextState === session.automaticContextState
        ? session
        : { ...session, automaticContextState: nextState }
    })
  }, [
    activeSessionId,
    sessionContext,
    state?.dismissedKey,
    updateActiveSession
  ])
  const dismiss = useCallback((): void => {
    updateActiveSession((session) => ({
      ...session,
      automaticContextState: dismissWorkspaceAgentAutomaticContext(
        session.automaticContextState,
        sessionContext
      )
    }))
  }, [sessionContext, updateActiveSession])
  const remove = useCallback((
    attachment: WorkspaceAgentPromptAttachment
  ): void => {
    const removesAutomatic = Boolean(
      sessionContext &&
      isSameWorkspaceAgentAttachment(
        attachment,
        sessionContext.attachment
      )
    )
    updateActiveSession((session) => ({
      ...session,
      automaticContextState: removesAutomatic
        ? dismissWorkspaceAgentAutomaticContext(
            session.automaticContextState,
            sessionContext
          )
        : session.automaticContextState,
      promptAttachments: session.promptAttachments.filter((candidate) =>
        !isSameWorkspaceAgentAttachment(candidate, attachment)
      )
    }))
  }, [sessionContext, updateActiveSession])
  return {
    promptAttachments: visiblePromptAttachments,
    dismiss,
    remove
  }
}
