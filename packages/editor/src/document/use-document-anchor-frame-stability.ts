import { useCallback } from 'react'
import type {
  Dispatch,
  MutableRefObject,
  SetStateAction
} from 'react'

import type { IncrementalSvgFrame } from '@tylina/editor-host/document-intelligence'
import type {
  EditorCompileFramePresentation
} from '../compile/use-compile-queue'
import type { EditorCompileQueueRequest } from '../compile/flow'
import {
  rejectDocumentAnchorPageCountChange,
  resolveDocumentAnchorFramePresentation,
  type EditorState
} from '../editor/state'

export type RejectedDocumentAnchorMoveResolver = (
  direction: 'left' | 'right' | 'up' | 'down',
  granularity: 'character'
) => void

export function useDocumentAnchorFrameStability({
  editorStateRef,
  resolveDocumentTargetMoveRef,
  setEditorState
}: {
  editorStateRef: MutableRefObject<EditorState>
  resolveDocumentTargetMoveRef?: MutableRefObject<
    RejectedDocumentAnchorMoveResolver | null
  >
  setEditorState: Dispatch<SetStateAction<EditorState>>
}): (
  request: EditorCompileQueueRequest,
  frame: IncrementalSvgFrame
) => EditorCompileFramePresentation {
  return useCallback((request, frame) => {
    const input = request.documentAnchorFrameProbe
    const currentState = editorStateRef.current
    const rejectedAnchor = rejectDocumentAnchorPageCountChange(
      currentState,
      frame.pageCount
    )
    if (rejectedAnchor) {
      editorStateRef.current = rejectedAnchor
      setEditorState(rejectedAnchor)
      const recovery = rejectedAnchor.documentAnchorPageCountRecovery
      if (recovery?.direction) {
        resolveDocumentTargetMoveRef?.current?.(
          recovery.direction,
          'character'
        )
      }
      return 'replace-with-full-render'
    }
    if (!input || frame.probedDocumentTarget === undefined) return 'present'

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
  }, [editorStateRef, resolveDocumentTargetMoveRef, setEditorState])
}
