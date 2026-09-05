import type { DocumentTarget } from '@tylina/document-intelligence'
import {
  useCallback,
  useRef,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction
} from 'react'

import {
  applyDocumentInlineMarkupTargetProjection,
  type EditorState
} from '../editor/state'
import type {
  DocumentCollapsedSourceFeedbackTargetHint
} from './feedback-resolution'

export function useDocumentResolvedTarget({
  editorStateRef,
  setEditorState,
  noteDocumentTarget
}: {
  editorStateRef: MutableRefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  noteDocumentTarget: (target: DocumentTarget | null) => void
}): {
  resolvedDocumentTargetRef:
    MutableRefObject<DocumentCollapsedSourceFeedbackTargetHint | null>
  noteResolvedDocumentTarget: (target: DocumentTarget | null) => void
} {
  const resolvedDocumentTargetRef =
    useRef<DocumentCollapsedSourceFeedbackTargetHint | null>(null)
  const noteResolvedDocumentTarget = useCallback((
    target: DocumentTarget | null
  ): void => {
    const state = editorStateRef.current
    resolvedDocumentTargetRef.current =
      target?.kind === 'text' &&
      target.range.start.offset === target.range.end.offset
        ? {
            workspaceRootPath: state.workspace.rootPath,
            sourceRevision: state.workspace.sourceRevision,
            filePath: target.range.filePath,
            offset: target.range.start.offset,
            target
          }
        : null
    noteDocumentTarget(target)
    const nextState = applyDocumentInlineMarkupTargetProjection(state, target)
    if (nextState !== state) {
      editorStateRef.current = nextState
      setEditorState(nextState)
    }
  }, [editorStateRef, noteDocumentTarget, setEditorState])

  return {
    resolvedDocumentTargetRef,
    noteResolvedDocumentTarget
  }
}
