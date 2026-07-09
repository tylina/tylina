import type { Dispatch, MutableRefObject, SetStateAction } from 'react'

import type { TylinaApi } from '../../../shared/document-intelligence'
import {
  applyDocumentDelete,
  applyDocumentBackspace,
  applyDocumentDeletionTargetResolution,
  applyDocumentTargetMoveIntent,
  applyDocumentTextInput,
  canApplyDocumentTargetMoveResolution,
  createDocumentCaretMoveTargetRange,
  createDocumentDeletionTargetContext,
  createDocumentDeletionTargetProbeRange,
  createDocumentTargetMoveContext,
  createDocumentTargetMoveIntent,
  createDocumentTargetMoveWorkspace,
  createEditorCompileRequestKey,
  type DocumentArrowDirection,
  type DocumentDeletionGranularity,
  type DocumentDeletionDirection,
  type DocumentMoveGranularity,
  type EditorState
} from '../editor/state'
import {
  createLabelAttachTargetSourceLensDraft,
  type SourceLensDraft
} from '../source-lens/model'

type DocumentTargetResolutionProvider = Pick<
  TylinaApi['documentIntelligence'],
  'documentTargetForSourceOffset' | 'labelAttachTargetForSourceOffset'
>

export interface DocumentTargetResolutionController {
  resolveDocumentTargetMove(
    direction: DocumentArrowDirection,
    granularity?: DocumentMoveGranularity
  ): void
  resolveDocumentTargetMoveFromState(
    sourceState: EditorState,
    direction: DocumentArrowDirection,
    granularity?: DocumentMoveGranularity,
    onSettled?: () => void
  ): void
  resolveDocumentDeletion(
    direction: DocumentDeletionDirection,
    granularity?: DocumentDeletionGranularity
  ): void
  resolveLabelAttachTrigger(): void
}

export function useDocumentTargetResolution({
  documentIntelligence,
  editorStateRef,
  setEditorState,
  openSourceLensDraft
}: {
  documentIntelligence: DocumentTargetResolutionProvider | undefined
  editorStateRef: MutableRefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  openSourceLensDraft(triggerDraft: SourceLensDraft): void
}): DocumentTargetResolutionController {
  function resolveDocumentTargetMove(
    direction: DocumentArrowDirection,
    granularity: DocumentMoveGranularity = 'character'
  ): void {
    resolveDocumentTargetMoveFromState(editorStateRef.current, direction, granularity)
  }

  function resolveDocumentTargetMoveFromState(
    sourceState: EditorState,
    direction: DocumentArrowDirection,
    granularity: DocumentMoveGranularity = 'character',
    onSettled?: () => void
  ): void {
    if (!documentIntelligence) {
      onSettled?.()
      return
    }

    const candidateRange = createDocumentCaretMoveTargetRange(
      sourceState,
      direction,
      granularity
    )
    if (!candidateRange) {
      onSettled?.()
      return
    }

    const workspace = createDocumentTargetMoveWorkspace(sourceState)
    const requestKey = createEditorCompileRequestKey(sourceState)
    const previousRange = sourceState.selectedSourceRange
    const context = createDocumentTargetMoveContext(sourceState, direction)

    void documentIntelligence
      .documentTargetForSourceOffset({
        workspace,
        filePath: candidateRange.filePath,
        offset: candidateRange.start.offset,
        context
      })
      .then((target) => {
        setEditorState((currentState) => {
          if (!canApplyDocumentTargetMoveResolution(currentState, {
            requestKey,
            workspace,
            previousRange
          })) {
            return currentState
          }

          const intent = createDocumentTargetMoveIntent({
            candidateRange,
            direction,
            target
          })

          return applyDocumentTargetMoveIntent(currentState, intent) ?? currentState
        })
      })
      .catch(() => undefined)
      .finally(() => onSettled?.())
  }

  function resolveDocumentDeletion(
    direction: DocumentDeletionDirection,
    granularity: DocumentDeletionGranularity = 'character'
  ): void {
    if (!documentIntelligence) {
      setEditorState((currentState) =>
        direction === 'backspace'
          ? applyDocumentBackspace(currentState, granularity)
          : applyDocumentDelete(currentState)
      )
      return
    }

    const sourceState = editorStateRef.current
    const probeRange = createDocumentDeletionTargetProbeRange(sourceState, direction)
    const context = createDocumentDeletionTargetContext(sourceState, direction)
    if (!probeRange || !context || !sourceState.selectedSourceRange) {
      setEditorState((currentState) =>
        direction === 'backspace'
          ? applyDocumentBackspace(currentState, granularity)
          : applyDocumentDelete(currentState)
      )
      return
    }

    const workspace = createDocumentTargetMoveWorkspace(sourceState)
    const requestKey = createEditorCompileRequestKey(sourceState)
    const previousRange = sourceState.selectedSourceRange

    void documentIntelligence
      .documentTargetForSourceOffset({
        workspace,
        filePath: sourceState.selectedSourceRange.filePath,
        offset: probeRange.start.offset,
        context
      })
      .then((target) => {
        setEditorState((currentState) => {
          if (!canApplyDocumentTargetMoveResolution(currentState, {
            requestKey,
            workspace,
            previousRange
          })) {
            return currentState
          }

          return applyDocumentDeletionTargetResolution(
            currentState,
            direction,
            target,
            granularity
          )
        })
      })
      .catch(() => undefined)
  }

  function resolveLabelAttachTrigger(): void {
    if (!documentIntelligence) {
      setEditorState((currentState) => applyDocumentTextInput(currentState, '<'))
      return
    }

    const sourceState = editorStateRef.current
    const selectedRange = sourceState.selectedSourceRange
    if (!selectedRange || selectedRange.start.offset !== selectedRange.end.offset) {
      setEditorState((currentState) => applyDocumentTextInput(currentState, '<'))
      return
    }

    const workspace = createDocumentTargetMoveWorkspace(sourceState)
    const requestKey = createEditorCompileRequestKey(sourceState)
    const previousRange = selectedRange

    void documentIntelligence
      .labelAttachTargetForSourceOffset({
        workspace,
        filePath: selectedRange.filePath,
        offset: selectedRange.start.offset
      })
      .then((target) => {
        const currentState = editorStateRef.current
        if (
          !canApplyDocumentTargetMoveResolution(currentState, {
            requestKey,
            workspace,
            previousRange
          })
        ) {
          return
        }

        const triggerDraft = createLabelAttachTargetSourceLensDraft(currentState, target)
        if (!triggerDraft) {
          setEditorState((latestState) =>
            canApplyDocumentTargetMoveResolution(latestState, {
              requestKey,
              workspace,
              previousRange
            })
              ? applyDocumentTextInput(latestState, '<')
              : latestState
          )
          return
        }

        openSourceLensDraft(triggerDraft)
      })
      .catch(() => {
        setEditorState((currentState) =>
          canApplyDocumentTargetMoveResolution(currentState, {
            requestKey,
            workspace,
            previousRange
          })
            ? applyDocumentTextInput(currentState, '<')
            : currentState
        )
      })
  }

  return {
    resolveDocumentTargetMove,
    resolveDocumentTargetMoveFromState,
    resolveDocumentDeletion,
    resolveLabelAttachTrigger
  }
}
