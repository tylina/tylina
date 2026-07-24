import type {
  Dispatch,
  MutableRefObject,
  SetStateAction
} from 'react'

import type { TylinaApi } from '../../../shared/document-intelligence'
import {
  useEditorCompileQueue,
  type EditorCompileQueueController
} from '../compile/use-compile-queue'
import type { EditorState } from '../editor/state'
import { useDocumentAnchorFrameStability } from './use-document-anchor-frame-stability'

type DocumentCompileProvider = Pick<
  TylinaApi['documentIntelligence'],
  'compileToIncrementalSvgFrame'
>

export function useDocumentCompileQueue({
  documentIntelligence,
  editorState,
  editorStateRef,
  setEditorState,
  hasLoadedWorkspaceSession,
  isBrowsingWorkspaceWithoutMain
}: {
  documentIntelligence: DocumentCompileProvider | undefined
  editorState: EditorState
  editorStateRef: MutableRefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  hasLoadedWorkspaceSession: boolean
  isBrowsingWorkspaceWithoutMain: boolean
}): EditorCompileQueueController {
  const resolveFramePresentation = useDocumentAnchorFrameStability({
    editorStateRef,
    setEditorState
  })
  return useEditorCompileQueue({
    documentIntelligence,
    editorState,
    editorStateRef,
    setEditorState,
    hasLoadedWorkspaceSession,
    isBrowsingWorkspaceWithoutMain,
    resolveFramePresentation
  })
}
