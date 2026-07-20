import { useCallback, useRef, useState } from 'react'
import type { Dispatch, MutableRefObject, SetStateAction } from 'react'

import type { TylinaApi } from '../../../shared/document-intelligence'
import type { EditorState, SourceSelection } from '../editor/state'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import { navigateFromWorkspaceSidebarTool } from './sidebar-tool-navigation'
import { useDocumentNodesController } from './use-document-nodes-controller'

export function useWorkspaceSidebarToolNavigation({
  documentIntelligence,
  editorState,
  editorStateRef,
  setEditorState,
  hasActiveSourceLens,
  sourceRepository
}: {
  documentIntelligence: TylinaApi['documentIntelligence'] | undefined
  editorState: EditorState
  editorStateRef: MutableRefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  hasActiveSourceLens: () => boolean
  sourceRepository(): MonacoWorkspaceSourceRepository
}): {
  documentFocusRequest: number
  navigate: (filePath: string, selection: SourceSelection) => void
  documentNodes: ReturnType<typeof useDocumentNodesController>
} {
  const [documentFocusRequest, setDocumentFocusRequest] = useState(0)
  const hasActiveSourceLensRef = useRef(hasActiveSourceLens)
  const sourceRepositoryRef = useRef(sourceRepository)
  hasActiveSourceLensRef.current = hasActiveSourceLens
  sourceRepositoryRef.current = sourceRepository
  const readHasActiveSourceLens = useCallback(
    () => hasActiveSourceLensRef.current(),
    []
  )
  const readSourceRepository = useCallback(
    () => sourceRepositoryRef.current(),
    []
  )
  const navigate = useCallback((filePath: string, selection: SourceSelection) => {
    navigateFromWorkspaceSidebarTool({
      documentIntelligence,
      editorStateRef,
      setEditorState,
      filePath,
      selection,
      requestDocumentFocus: () => {
        setDocumentFocusRequest((request) => request + 1)
      }
    })
  }, [documentIntelligence, editorStateRef, setEditorState])
  const documentNodes = useDocumentNodesController({
    api: documentIntelligence,
    hasActiveSourceLens: readHasActiveSourceLens,
    editorState,
    editorStateRef,
    setEditorState,
    sourceRepository: readSourceRepository
  })

  return { documentFocusRequest, navigate, documentNodes }
}
