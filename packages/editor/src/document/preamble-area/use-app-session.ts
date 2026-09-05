import type { Dispatch, MutableRefObject, SetStateAction } from 'react'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type { MonacoWorkspaceSourceRepository } from '../../editor/source-repository/monaco-workspace-source-repository'
import type { EditorState } from '../../editor/state'
import { createDocumentPreambleLanguageContext } from './language-context'
import { useDocumentPreambleArea } from './use-preamble-area'

export function useDocumentPreambleAppSession({
  api,
  repository,
  state,
  stateRef,
  setState,
  hasLoadedWorkspaceSession,
  isBrowsingWorkspaceWithoutMain,
  hasActiveSourceLens
}: {
  api: TylinaApi['documentIntelligence'] | undefined
  repository: MonacoWorkspaceSourceRepository
  state: EditorState
  stateRef: MutableRefObject<EditorState>
  setState: Dispatch<SetStateAction<EditorState>>
  hasLoadedWorkspaceSession: boolean
  isBrowsingWorkspaceWithoutMain: boolean
  hasActiveSourceLens: boolean
}) {
  const controller = useDocumentPreambleArea({
    api,
    repository,
    state,
    stateRef,
    setState,
    available:
      hasLoadedWorkspaceSession &&
      !isBrowsingWorkspaceWithoutMain &&
      !hasActiveSourceLens &&
      (state.mode === 'document' || state.mode === 'split') &&
      state.preview.kind === 'typst'
  })
  return {
    controller,
    languageContext: createDocumentPreambleLanguageContext({ state, controller })
  }
}
