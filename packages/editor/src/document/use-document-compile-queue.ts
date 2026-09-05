import type {
  Dispatch,
  MutableRefObject,
  SetStateAction
} from 'react'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  useEditorCompileQueue,
  type EditorCompileQueueController
} from '../compile/use-compile-queue'
import type { EditorCompileQueueRequest } from '../compile/flow'
import type { EditorState } from '../editor/state'
import {
  useDocumentAnchorFrameStability,
  type RejectedDocumentAnchorMoveResolver
} from './use-document-anchor-frame-stability'

type DocumentCompileProvider = Pick<
  TylinaApi['documentIntelligence'],
  'compileToIncrementalSvgFrame'
>

export function useDocumentCompileQueue({
  documentIntelligence,
  editorState,
  editorStateRef,
  resolveDocumentTargetMoveRef,
  setEditorState,
  hasLoadedWorkspaceSession,
  isBrowsingWorkspaceWithoutMain,
  onCompileSettled
}: {
  documentIntelligence: DocumentCompileProvider | undefined
  editorState: EditorState
  editorStateRef: MutableRefObject<EditorState>
  resolveDocumentTargetMoveRef?: MutableRefObject<
    RejectedDocumentAnchorMoveResolver | null
  >
  setEditorState: Dispatch<SetStateAction<EditorState>>
  hasLoadedWorkspaceSession: boolean
  isBrowsingWorkspaceWithoutMain: boolean
  onCompileSettled?: (
    request: EditorCompileQueueRequest,
    outcome: 'presented' | 'failed'
  ) => void
}): EditorCompileQueueController {
  const resolveFramePresentation = useDocumentAnchorFrameStability({
    editorStateRef,
    resolveDocumentTargetMoveRef,
    setEditorState
  })
  return useEditorCompileQueue({
    documentIntelligence,
    editorState,
    editorStateRef,
    setEditorState,
    hasLoadedWorkspaceSession,
    isBrowsingWorkspaceWithoutMain,
    resolveFramePresentation,
    onCompileSettled
  })
}
