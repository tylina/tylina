import type { Dispatch, JSX, MutableRefObject, SetStateAction } from 'react'

import type { WorkspaceHistoryApi } from '@tylina/editor-host/workspace-history'
import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type { EditorState } from '../editor/state'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import { clearWorkspaceHistoryRestoreFeedback } from './model'
import type { WorkspaceHistoryOpenRequest } from './open-request'
import { WorkspaceHistoryRuntime } from './runtime'

export function ConnectedWorkspaceHistoryRuntime({
  api,
  gitRootPath,
  documentIntelligence,
  state,
  stateRef,
  setState,
  repository,
  available,
  openRequest,
  sourceLensActive,
  recoveryRequired
}: {
  api: WorkspaceHistoryApi | undefined
  gitRootPath?: string
  documentIntelligence?: TylinaApi['documentIntelligence']
  state: EditorState
  stateRef: MutableRefObject<EditorState>
  setState: Dispatch<SetStateAction<EditorState>>
  repository: MonacoWorkspaceSourceRepository
  available: boolean
  openRequest: WorkspaceHistoryOpenRequest
  sourceLensActive: boolean
  recoveryRequired: boolean
}): JSX.Element | null {
  return (
    <WorkspaceHistoryRuntime
      api={api}
      gitRootPath={gitRootPath}
      documentIntelligence={documentIntelligence}
      workspace={state.workspace}
      repository={repository}
      available={available}
      openRequest={openRequest}
      recoveryRequired={recoveryRequired}
      canRestore={
        !sourceLensActive &&
        !state.sourceLensPreview &&
        !state.preamblePreview &&
        !state.documentNodeDragPreview &&
        !state.documentComposition &&
        !state.documentAnchor &&
        state.activeEditingSurface !== 'preamble'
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
