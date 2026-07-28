import type { Dispatch, JSX, MutableRefObject, SetStateAction } from 'react'

import type { WorkspaceHistoryApi } from '../../../shared/workspace-history'
import type { TylinaApi } from '../../../shared/document-intelligence'
import type { EditorState } from '../editor/state'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import { clearWorkspaceHistoryRestoreFeedback } from './model'
import { WorkspaceHistoryRuntime } from './runtime'

export function ConnectedWorkspaceHistoryRuntime({
  api,
  documentIntelligence,
  state,
  stateRef,
  setState,
  repository,
  available,
  openRequestId,
  sourceLensActive,
  recoveryRequired
}: {
  api: WorkspaceHistoryApi | undefined
  documentIntelligence?: TylinaApi['documentIntelligence']
  state: EditorState
  stateRef: MutableRefObject<EditorState>
  setState: Dispatch<SetStateAction<EditorState>>
  repository: MonacoWorkspaceSourceRepository
  available: boolean
  openRequestId: number
  sourceLensActive: boolean
  recoveryRequired: boolean
}): JSX.Element | null {
  return (
    <WorkspaceHistoryRuntime
      api={api}
      documentIntelligence={documentIntelligence}
      workspace={state.workspace}
      repository={repository}
      available={available}
      openRequestId={openRequestId}
      recoveryRequired={recoveryRequired}
      canRestore={
        !sourceLensActive &&
        !state.sourceLensPreview &&
        !state.documentNodeDragPreview &&
        !state.documentComposition &&
        !state.documentAnchor &&
        state.activeEditingSurface !== 'prefix'
      }
      onRestoreApplied={() => {
        setState((current) => {
          const next = clearWorkspaceHistoryRestoreFeedback(current)
          stateRef.current = next
          return next
        })
      }}
    />
  )
}
