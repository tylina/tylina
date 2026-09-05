import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState
} from 'react'

import type {
  WorkspaceAgentEvent
} from '@tylina/editor-host/workspace-agent'
import type {
  WorkspaceHistoryCaptureContext,
  WorkspaceHistoryReviewTarget
} from '../history/open-request'
import {
  WorkspaceAgentEditHistoryCoordinator,
  createWorkspaceAgentHistoryReviewTargets
} from './edit-history'

const MAX_REVIEW_TARGETS = 160

export function useWorkspaceAgentEditHistory(
  context: WorkspaceHistoryCaptureContext | undefined
): {
  reviewTargets: ReadonlyMap<string, WorkspaceHistoryReviewTarget>
  handleEvent(
    event: WorkspaceAgentEvent,
    sessionWorkspaceRootPath: string | null,
    agentId: string | null,
    agentSessionId: string | null
  ): void
} {
  const [reviewTargets, setReviewTargets] =
    useState<ReadonlyMap<string, WorkspaceHistoryReviewTarget>>(new Map())
  const coordinatorRef = useRef<WorkspaceAgentEditHistoryCoordinator | null>(null)
  const contextRef = useRef(context)
  contextRef.current = context

  useEffect(() => {
    coordinatorRef.current?.dispose()
    if (!context) {
      coordinatorRef.current = null
      setReviewTargets(new Map())
      return
    }
    const coordinator = new WorkspaceAgentEditHistoryCoordinator({
      record: context.api.record,
      onReviewTarget(key, target) {
        setReviewTargets((current) => {
          const next = new Map(current)
          next.delete(key)
          next.set(key, target)
          while (next.size > MAX_REVIEW_TARGETS) {
            const oldest = next.keys().next().value
            if (typeof oldest !== 'string') break
            next.delete(oldest)
          }
          return next
        })
      },
      onError(error) {
        console.error('Workspace Agent edit history failed', error)
      }
    })
    coordinatorRef.current = coordinator
    let active = true
    setReviewTargets(new Map())
    void context.api.list(context.workspaceRootPath).then((entries) => {
      if (!active) return
      const restored = createWorkspaceAgentHistoryReviewTargets(
        context.workspaceRootPath,
        entries
      )
      setReviewTargets((current) => {
        const next = new Map(restored)
        for (const [key, target] of current) next.set(key, target)
        while (next.size > MAX_REVIEW_TARGETS) {
          const oldest = next.keys().next().value
          if (typeof oldest !== 'string') break
          next.delete(oldest)
        }
        return next
      })
    }).catch((error: unknown) => {
      if (active) console.error('Workspace Agent edit history load failed', error)
    })
    return () => {
      active = false
      coordinator.dispose()
    }
  }, [context?.api, context?.workspaceRootPath])

  useLayoutEffect(() => {
    const coordinator = coordinatorRef.current
    if (!coordinator?.hasPendingMutations()) return
    const current = contextRef.current
    coordinator.updateWorkspaceSnapshot(
      current?.getSnapshot() ?? null,
      current?.stable ?? true
    )
  }, [
    context?.workspaceRootPath,
    context?.sourceRevision,
    context?.stable
  ])

  const handleEvent = useCallback((
    event: WorkspaceAgentEvent,
    sessionWorkspaceRootPath: string | null,
    agentId: string | null,
    agentSessionId: string | null
  ) => {
    if (event.type !== 'tool-call') return
    const coordinator = coordinatorRef.current
    if (!coordinator) return
    const current = contextRef.current
    coordinator.updateWorkspaceSnapshot(
      current?.getSnapshot() ?? null,
      current?.stable ?? true
    )
    coordinator.handleEvent(
      event,
      sessionWorkspaceRootPath,
      agentId,
      agentSessionId
    )
  }, [])

  return { reviewTargets, handleEvent }
}
