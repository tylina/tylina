import { useCallback, useState } from 'react'
import type { Dispatch, MutableRefObject, SetStateAction } from 'react'

import type { TylinaApi } from '../../../shared/document-intelligence'
import type { EditorState, SourceSelection } from '../editor/state'
import { navigateFromWorkspaceSidebarTool } from './sidebar-tool-navigation'

export function useWorkspaceSidebarToolNavigation({
  documentIntelligence,
  editorStateRef,
  setEditorState
}: {
  documentIntelligence: TylinaApi['documentIntelligence'] | undefined
  editorStateRef: MutableRefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
}): {
  documentFocusRequest: number
  navigate: (filePath: string, selection: SourceSelection) => void
} {
  const [documentFocusRequest, setDocumentFocusRequest] = useState(0)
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

  return { documentFocusRequest, navigate }
}
