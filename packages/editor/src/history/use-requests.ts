import {
  useCallback,
  useState,
  type MutableRefObject
} from 'react'

import { createWorkspacePathKey } from '@tylina/editor-host/workspace-path'
import type { WorkspaceHistoryApi } from '@tylina/editor-host/workspace-history'
import type { EditorState } from '../editor/state'
import { createWorkspaceHistoryRecordRequest } from './model'
import type {
  WorkspaceHistoryCaptureContext,
  WorkspaceHistoryOpenRequest,
  WorkspaceHistoryReviewTarget
} from './open-request'

export function useWorkspaceHistoryRequests({
  api,
  available,
  stateRef,
  sourceRevision,
  stable
}: {
  api: WorkspaceHistoryApi | undefined
  available: boolean
  stateRef: MutableRefObject<EditorState>
  sourceRevision: number
  stable: boolean
}): {
  openRequest: WorkspaceHistoryOpenRequest
  requestOpen(target?: WorkspaceHistoryReviewTarget, options?: Pick<
    WorkspaceHistoryOpenRequest,
    'view' | 'gitCommit' | 'gitParagraph'
  >): void
  agentContext: WorkspaceHistoryCaptureContext | undefined
} {
  const [openRequest, setOpenRequest] = useState<WorkspaceHistoryOpenRequest>({
    id: 0,
    target: null
  })
  const getSnapshot = useCallback(
    () => createWorkspaceHistoryRecordRequest(stateRef.current.workspace),
    [stateRef]
  )
  const requestOpen = useCallback((target?: WorkspaceHistoryReviewTarget, options?: Pick<
    WorkspaceHistoryOpenRequest,
    'view' | 'gitCommit' | 'gitParagraph'
  >) => {
    if (
      target &&
      createWorkspacePathKey(target.rootPath) !==
        createWorkspacePathKey(stateRef.current.workspace.rootPath)
    ) return
    setOpenRequest((current) => ({
      id: current.id + 1,
      target: target ?? null,
      ...options
    }))
  }, [stateRef])
  return {
    openRequest,
    requestOpen,
    agentContext: api && available
      ? {
          api,
          getSnapshot,
          workspaceRootPath: stateRef.current.workspace.rootPath,
          sourceRevision,
          stable
        }
      : undefined
  }
}
