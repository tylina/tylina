import {
  useCallback,
  useEffect,
  useRef
} from 'react'

import type {
  WorkspaceAgentApi
} from '@tylina/editor-host/workspace-agent'
import { useI18n } from '../app/locale'
import {
  persistWorkspaceAgentConfigPreference,
  readWorkspaceAgentConfigPreferences,
  resolveWorkspaceAgentConfigPreferences
} from './preference'
import type {
  WorkspaceAgentConversationState
} from './session-state'

type UpdateWorkspaceAgentSession = (
  sessionId: string,
  update: (
    session: WorkspaceAgentConversationState
  ) => WorkspaceAgentConversationState
) => void

export function useWorkspaceAgentConfigPreferences({
  api,
  activeSession,
  updateSession
}: {
  api: WorkspaceAgentApi
  activeSession: WorkspaceAgentConversationState | null
  updateSession: UpdateWorkspaceAgentSession
}): (
  configId: string,
  value: string | boolean
) => Promise<void> {
  const { t } = useI18n()
  const restoredSessionIdsRef = useRef(new Set<string>())
  const descriptor = activeSession?.descriptor ?? null
  const view = activeSession?.view ?? null

  const setSessionConfigOption = useCallback(async (
    configId: string,
    value: string | boolean
  ) => {
    const sessionId = descriptor?.id
    if (!sessionId) return
    updateSession(sessionId, (session) => ({
      ...session,
      pendingConfigOptionId: configId,
      localError: null
    }))
    try {
      await api.setConfigOption({ sessionId, configId, value })
      persistWorkspaceAgentConfigPreference(
        descriptor.agentId,
        configId,
        value
      )
    } catch (error) {
      updateSession(sessionId, (session) => ({
        ...session,
        pendingConfigOptionId: null,
        localError: t('agent.configUpdateFailed', {
          message: formatError(error)
        })
      }))
    }
  }, [api, descriptor, t, updateSession])

  useEffect(() => {
    const sessionId = descriptor?.id
    const agentId = descriptor?.agentId
    const options = view?.configOptions ?? []
    if (
      !sessionId ||
      !agentId ||
      view?.status !== 'ready' ||
      options.length === 0 ||
      restoredSessionIdsRef.current.has(sessionId)
    ) {
      return
    }
    restoredSessionIdsRef.current.add(sessionId)
    const changes = resolveWorkspaceAgentConfigPreferences(
      options,
      readWorkspaceAgentConfigPreferences(agentId)
    )
    if (changes.length === 0) return

    void (async () => {
      for (const change of changes) {
        updateSession(sessionId, (session) => ({
          ...session,
          pendingConfigOptionId: change.configId,
          localError: null
        }))
        try {
          await api.setConfigOption({
            sessionId,
            configId: change.configId,
            value: change.value
          })
        } catch (error) {
          updateSession(sessionId, (session) => ({
            ...session,
            pendingConfigOptionId: null,
            localError: t('agent.configUpdateFailed', {
              message: formatError(error)
            })
          }))
          return
        }
      }
    })()
  }, [
    api,
    descriptor?.agentId,
    descriptor?.id,
    t,
    updateSession,
    view?.configOptions,
    view?.status
  ])

  return setSessionConfigOption
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
