import { useCallback } from 'react'

import type {
  WorkspaceAgentApi,
  WorkspaceAgentPromptAttachment,
  WorkspaceAgentPromptRequest,
  WorkspaceAgentSessionStatus,
  WorkspaceAgentWorkspaceEntryAttachment
} from '@tylina/editor-host/workspace-agent'
import type {
  WorkspaceAgentSkillId,
  WorkspaceAgentSkillTarget
} from '@tylina/editor-host/workspace-agent-skills'
import { useI18n } from '../app/locale'
import {
  mergeWorkspaceAgentPromptAttachments
} from './attachments'
import type {
  WorkspaceAgentConversationState
} from './session-state'

export function useWorkspaceAgentPromptSubmission({
  api,
  sessionId,
  status,
  prompt,
  promptSkillId,
  skillTarget,
  promptAttachments,
  documentContextAttachments,
  submittedDocumentContextKey,
  lastPromptRequest,
  lastPromptDocumentContextKey,
  canRetryLastPrompt,
  updateSession,
  onSubmitStarted,
  onRestoreDraftFocus
}: {
  api: WorkspaceAgentApi
  sessionId: string | null
  status: WorkspaceAgentSessionStatus | null
  prompt: string
  promptSkillId: WorkspaceAgentSkillId | null
  skillTarget: WorkspaceAgentSkillTarget
  promptAttachments: WorkspaceAgentPromptAttachment[]
  documentContextAttachments: WorkspaceAgentWorkspaceEntryAttachment[]
  submittedDocumentContextKey: string | null
  lastPromptRequest: WorkspaceAgentPromptRequest | null
  lastPromptDocumentContextKey: string | null
  canRetryLastPrompt: boolean
  updateSession(
    sessionId: string,
    update: (
      session: WorkspaceAgentConversationState
    ) => WorkspaceAgentConversationState
  ): void
  onSubmitStarted(sessionId: string): void
  onRestoreDraftFocus(sessionId: string): void
}): {
  submitPrompt(): Promise<void>
  retryLastPrompt(): Promise<void>
} {
  const { t } = useI18n()
  const submitPrompt = useCallback(async () => {
    const text = prompt.trim()
    if (!sessionId || !text || status !== 'ready') return
    const oneShotAttachments = promptAttachments
    const oneShotSkillId = promptSkillId
    const skill = oneShotSkillId
      ? { id: oneShotSkillId, target: skillTarget }
      : null
    const documentContextKey = createDocumentContextSubmissionKey(
      documentContextAttachments
    )
    const pendingDocumentContextAttachments =
      documentContextKey === submittedDocumentContextKey
        ? []
        : documentContextAttachments
    const attachments = mergeWorkspaceAgentPromptAttachments(
      pendingDocumentContextAttachments,
      oneShotAttachments
    )
    const request: WorkspaceAgentPromptRequest = {
      sessionId,
      prompt: text,
      ...(skill ? { skill } : {}),
      ...(attachments.length > 0 ? { attachments } : {})
    }
    updateSession(sessionId, (session) => ({
      ...session,
      prompt: '',
      promptSkillId: null,
      promptAttachments: [],
      lastPromptRequest: request,
      lastPromptDocumentContextKey: documentContextKey,
      canRetryLastPrompt: false,
      view: { ...session.view, error: null },
      localError: null
    }))
    onSubmitStarted(sessionId)
    try {
      await api.prompt(request)
      updateSession(sessionId, (session) => ({
        ...session,
        submittedDocumentContextKey: documentContextKey
      }))
    } catch (error) {
      updateSession(sessionId, (session) => ({
        ...session,
        prompt: session.prompt.length > 0 ? session.prompt : text,
        promptSkillId: session.promptSkillId ?? oneShotSkillId,
        promptAttachments: mergeWorkspaceAgentPromptAttachments(
          oneShotAttachments,
          session.promptAttachments
        ),
        canRetryLastPrompt: true,
        localError: t('agent.requestFailed', {
          message: error instanceof Error ? error.message : String(error)
        })
      }))
      onRestoreDraftFocus(sessionId)
    }
  }, [
    api,
    documentContextAttachments,
    onRestoreDraftFocus,
    onSubmitStarted,
    prompt,
    promptAttachments,
    promptSkillId,
    sessionId,
    skillTarget,
    status,
    submittedDocumentContextKey,
    t,
    updateSession
  ])

  const retryLastPrompt = useCallback(async () => {
    if (
      !sessionId ||
      status !== 'ready' ||
      !canRetryLastPrompt ||
      !lastPromptRequest
    ) return
    const request = { ...lastPromptRequest, sessionId }
    updateSession(sessionId, (session) => ({
      ...session,
      lastPromptRequest: request,
      canRetryLastPrompt: false,
      view: { ...session.view, error: null },
      localError: null
    }))
    onSubmitStarted(sessionId)
    try {
      await api.prompt(request)
      updateSession(sessionId, (session) => ({
        ...session,
        submittedDocumentContextKey:
          lastPromptDocumentContextKey ?? session.submittedDocumentContextKey
      }))
    } catch (error) {
      updateSession(sessionId, (session) => ({
        ...session,
        canRetryLastPrompt: true,
        localError: t('agent.requestFailed', {
          message: error instanceof Error ? error.message : String(error)
        })
      }))
      onRestoreDraftFocus(sessionId)
    }
  }, [
    api,
    canRetryLastPrompt,
    lastPromptDocumentContextKey,
    lastPromptRequest,
    onRestoreDraftFocus,
    onSubmitStarted,
    sessionId,
    status,
    t,
    updateSession
  ])

  return { submitPrompt, retryLastPrompt }
}

function createDocumentContextSubmissionKey(
  attachments: WorkspaceAgentWorkspaceEntryAttachment[]
): string {
  return JSON.stringify(attachments.map((attachment) => [
    attachment.entryKind,
    attachment.path
  ]))
}
