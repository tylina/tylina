import { useCallback, useRef, useState } from 'react'
import type { Dispatch, MutableRefObject, SetStateAction } from 'react'
import type { DocumentNode } from '@tylina/document-intelligence'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type { EditorState, SourceSelection } from '../editor/state'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import type { SourceEditSurfaceResolver } from '../editor/source-edit-surface'
import type { QuickInsertInvocation } from '../quick-insert/model'
import type { SourceLensDraft } from '../source-lens/model'
import { navigateFromWorkspaceSidebarTool } from './sidebar-tool-navigation'
import {
  useDocumentNodeArgumentEditor,
  type DocumentNodeArgumentEditor
} from './use-document-node-argument-editor'
import { useDocumentNodesController } from './use-document-nodes-controller'
import {
  useWorkspaceAgentSemanticNodeContext
} from '../workspace-agent/use-semantic-node-context'

export function useWorkspaceSidebarToolNavigation({
  documentIntelligence,
  editorState,
  editorStateRef,
  setEditorState,
  hasActiveSourceLens,
  sourceRepository,
  requestQuickInsert,
  openSourceEditSurface,
  openSourceLensDraft
}: {
  documentIntelligence: TylinaApi['documentIntelligence'] | undefined
  editorState: EditorState
  editorStateRef: MutableRefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  hasActiveSourceLens: () => boolean
  sourceRepository(): MonacoWorkspaceSourceRepository
  requestQuickInsert(invocation: QuickInsertInvocation): void
  openSourceEditSurface: SourceEditSurfaceResolver
  openSourceLensDraft(draft: SourceLensDraft): void
}): {
  documentFocusRequest: number
  navigate: (
    filePath: string,
    selection: SourceSelection,
    options?: {
      preserveExactSelection?: boolean
      preserveDocumentPageCount?: boolean
      focusDocument?: boolean
    }
  ) => void
  selectDocumentNode(node: DocumentNode): void
  semanticNodeContext: ReturnType<
    typeof useWorkspaceAgentSemanticNodeContext
  >['context']
  documentNodes: ReturnType<typeof useDocumentNodesController> & DocumentNodeArgumentEditor
} {
  const [documentFocusRequest, setDocumentFocusRequest] = useState(0)
  const navigationRequestRef = useRef(0)
  const hasActiveSourceLensRef = useRef(hasActiveSourceLens)
  const sourceRepositoryRef = useRef(sourceRepository)
  const requestQuickInsertRef = useRef(requestQuickInsert)
  hasActiveSourceLensRef.current = hasActiveSourceLens
  sourceRepositoryRef.current = sourceRepository
  requestQuickInsertRef.current = requestQuickInsert
  const readHasActiveSourceLens = useCallback(
    () => hasActiveSourceLensRef.current(),
    []
  )
  const readSourceRepository = useCallback(
    () => sourceRepositoryRef.current(),
    []
  )
  const openQuickInsert = useCallback(
    (invocation: QuickInsertInvocation) => requestQuickInsertRef.current(invocation),
    []
  )
  const requestDocumentFocus = useCallback(() => {
    setDocumentFocusRequest((request) => request + 1)
  }, [])
  const invalidatePendingNavigation = useCallback(() => {
    navigationRequestRef.current += 1
  }, [])
  const navigate = useCallback((
    filePath: string,
    selection: SourceSelection,
    options?: {
      preserveExactSelection?: boolean
      preserveDocumentPageCount?: boolean
      focusDocument?: boolean
    }
  ) => {
    const navigationRequest = ++navigationRequestRef.current
    navigateFromWorkspaceSidebarTool({
      documentIntelligence,
      editorStateRef,
      setEditorState,
      filePath,
      selection,
      preserveExactSelection: options?.preserveExactSelection,
      preserveDocumentPageCount: options?.preserveDocumentPageCount,
      focusDocument: options?.focusDocument,
      requestDocumentFocus,
      openSourceEditSurface,
      isCurrentRequest: () => navigationRequestRef.current === navigationRequest
    })
  }, [
    documentIntelligence,
    editorStateRef,
    openSourceEditSurface,
    requestDocumentFocus,
    setEditorState
  ])
  const documentNodesController = useDocumentNodesController({
    api: documentIntelligence,
    hasActiveSourceLens: readHasActiveSourceLens,
    editorState,
    editorStateRef,
    setEditorState,
    sourceRepository: readSourceRepository,
    requestDocumentFocus,
    requestQuickInsert: openQuickInsert,
    openSourceLensDraft
  })
  const documentNodeArgumentEditor = useDocumentNodeArgumentEditor({
    editorStateRef,
    setEditorState,
    hasActiveSourceLens: readHasActiveSourceLens,
    sourceRepository: readSourceRepository,
    onBeforeOpen: invalidatePendingNavigation,
    openSourceLensDraft
  })
  const semanticNode = useWorkspaceAgentSemanticNodeContext({
    workspace: editorState.workspace,
    selectedSourceRange: editorState.selectedSourceRange
  })

  return {
    documentFocusRequest,
    navigate,
    selectDocumentNode: semanticNode.selectNode,
    semanticNodeContext: semanticNode.context,
    documentNodes: {
      ...documentNodesController,
      ...documentNodeArgumentEditor
    }
  }
}
