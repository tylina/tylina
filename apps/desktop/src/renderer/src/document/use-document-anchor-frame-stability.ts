import { useCallback } from 'react'
import type {
  Dispatch,
  MutableRefObject,
  SetStateAction
} from 'react'

import type { IncrementalSvgFrame } from '../../../shared/document-intelligence'
import type {
  EditorCompileFramePresentation
} from '../compile/use-compile-queue'
import type { EditorCompileQueueRequest } from '../compile/flow'
import {
  resolveDocumentAnchorFramePresentation,
  type EditorState
} from '../editor/state'

export function useDocumentAnchorFrameStability({
  editorStateRef,
  setEditorState
}: {
  editorStateRef: MutableRefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
}): (
  request: EditorCompileQueueRequest,
  frame: IncrementalSvgFrame
) => EditorCompileFramePresentation {
  return useCallback((request, frame) => {
    const input = request.documentAnchorFrameProbe
    if (!input || frame.probedDocumentTarget === undefined) return 'present'

    const currentState = editorStateRef.current
    const decision = resolveDocumentAnchorFramePresentation(
      currentState,
      input,
      frame.probedDocumentTarget
    )
    if (decision.kind === 'present') {
      return 'present'
    }

    editorStateRef.current = decision.state
    setEditorState(decision.state)
    return 'replace-with-full-render'
  }, [editorStateRef, setEditorState])
}
