import type { Dispatch, MutableRefObject, SetStateAction } from 'react'

import type { TylinaApi } from '../../../shared/document-intelligence'
import {
  applyDocumentDeletionTargetResolution,
  applyDocumentSelectionMove,
  applyDocumentStructureSelectionReturnMove,
  applyResolvedDocumentSelectionMove,
  applyDocumentTargetMoveIntent,
  canApplyDocumentEditTargetResolution,
  canApplyDocumentTargetMoveResolution,
  createDocumentCaretMoveTargetRange,
  createDocumentDeletionTargetContext,
  createDocumentDeletionTargetProbeRange,
  createDocumentSelectionMoveTargetRange,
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
import { isSameSourceRange } from '../editor/source-range'
import type { DocumentSourceCommands } from '../editor/source-repository/document-source-commands'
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
  resolveDocumentSelectionMove(
    direction: DocumentArrowDirection,
    granularity?: DocumentMoveGranularity
  ): void
  resolveDocumentDeletion(
    direction: DocumentDeletionDirection,
    granularity?: DocumentDeletionGranularity
  ): void
  toggleDocumentInlineStyle(style: 'strong' | 'emph'): void
  resolveLabelAttachTrigger(): void
}

export function useDocumentTargetResolution({
  documentIntelligence,
  editorStateRef,
  setEditorState,
  sourceCommands,
  openSourceLensDraft
}: {
  documentIntelligence: DocumentTargetResolutionProvider | undefined
  editorStateRef: MutableRefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  sourceCommands: DocumentSourceCommands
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
    const returnState = applyDocumentStructureSelectionReturnMove(sourceState, direction)
    if (returnState) {
      setEditorState((currentState) =>
        applyDocumentStructureSelectionReturnMove(currentState, direction) ?? currentState
      )
      onSettled?.()
      return
    }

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

  function resolveDocumentSelectionMove(
    direction: DocumentArrowDirection,
    granularity: DocumentMoveGranularity = 'character'
  ): void {
    const sourceState = editorStateRef.current
    if (!documentIntelligence) {
      setEditorState((state) => applyDocumentSelectionMove(state, direction, granularity))
      return
    }

    const candidateRange = createDocumentSelectionMoveTargetRange(
      sourceState,
      direction,
      granularity
    )
    if (!candidateRange) {
      return
    }
    const workspace = createDocumentTargetMoveWorkspace(sourceState)
    const requestKey = createEditorCompileRequestKey(sourceState)
    const previousRange = sourceState.selectedSourceRange
    const focusOffset =
      sourceState.documentSelectionFocusOffset ??
      (direction === 'left' || direction === 'up'
        ? previousRange?.start.offset
        : previousRange?.end.offset)

    void documentIntelligence
      .documentTargetForSourceOffset({
        workspace,
        filePath: candidateRange.filePath,
        offset: candidateRange.start.offset,
        context: previousRange
          ? {
              selectedStartOffset: previousRange.start.offset,
              selectedEndOffset: previousRange.end.offset,
              originStartOffset: focusOffset,
              originEndOffset: focusOffset,
              direction,
              intent: 'select'
            }
          : undefined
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
          return applyResolvedDocumentSelectionMove(currentState, direction, target)
        })
      })
      .catch(() => undefined)
  }

  function resolveDocumentDeletion(
    direction: DocumentDeletionDirection,
    granularity: DocumentDeletionGranularity = 'character'
  ): void {
    if (!documentIntelligence) {
      sourceCommands.delete(direction, granularity)
      return
    }

    const sourceState = editorStateRef.current
    const probeRange = createDocumentDeletionTargetProbeRange(sourceState, direction)
    const context = createDocumentDeletionTargetContext(sourceState, direction)
    if (!probeRange || !context || !sourceState.selectedSourceRange) {
      sourceCommands.delete(direction, granularity)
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
        const currentState = editorStateRef.current
        if (!canApplyDocumentEditTargetResolution(currentState, {
          requestKey,
          workspace,
          previousRange
        })) {
          return
        }
        if (!target || target.kind === 'text') {
          sourceCommands.delete(direction, granularity)
          return
        }

        if (
          target.paired &&
          target.paired.contentRange.start.offset === target.paired.contentRange.end.offset &&
          isSameSourceRange(previousRange, target.paired.contentRange)
        ) {
          sourceCommands.deleteRange(target.range)
          return
        }

        setEditorState((currentState) => {
          if (!canApplyDocumentEditTargetResolution(currentState, {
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

  function toggleDocumentInlineStyle(style: 'strong' | 'emph'): void {
    const sourceState = editorStateRef.current
    const selectedRange = sourceState.selectedSourceRange
    if (!selectedRange) {
      return
    }
    if (!documentIntelligence) {
      sourceCommands.wrapSelection(style === 'strong' ? '*' : '_')
      return
    }

    const workspace = createDocumentTargetMoveWorkspace(sourceState)
    const requestKey = createEditorCompileRequestKey(sourceState)
    const marker = style === 'strong' ? '*' : '_'

    void documentIntelligence
      .documentTargetForSourceOffset({
        workspace,
        filePath: selectedRange.filePath,
        offset: selectedRange.start.offset,
        context: {
          selectedStartOffset: selectedRange.start.offset,
          selectedEndOffset: selectedRange.end.offset,
          originStartOffset: selectedRange.start.offset,
          originEndOffset: selectedRange.end.offset,
          direction: 'right',
          intent: 'inspectPair'
        }
      })
      .then((target) => {
        const currentState = editorStateRef.current
        if (!canApplyDocumentEditTargetResolution(currentState, {
          requestKey,
          workspace,
          previousRange: selectedRange
        })) {
          return
        }

        if (
          target?.paired?.kind === style &&
          (isSameSourceRange(selectedRange, target.range) ||
            isSameSourceRange(selectedRange, target.paired.contentRange))
        ) {
          sourceCommands.unwrapPair(target.range, target.paired.contentRange)
          return
        }

        sourceCommands.wrapSelection(marker)
      })
      .catch(() => {
        const currentState = editorStateRef.current
        if (canApplyDocumentEditTargetResolution(currentState, {
          requestKey,
          workspace,
          previousRange: selectedRange
        })) {
          sourceCommands.wrapSelection(marker)
        }
      })
  }

  function resolveLabelAttachTrigger(): void {
    if (!documentIntelligence) {
      sourceCommands.insertText('<')
      return
    }

    const sourceState = editorStateRef.current
    const selectedRange = sourceState.selectedSourceRange
    if (!selectedRange || selectedRange.start.offset !== selectedRange.end.offset) {
      sourceCommands.insertText('<')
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
          sourceCommands.insertText('<')
          return
        }

        openSourceLensDraft(triggerDraft)
      })
      .catch(() => {
        const currentState = editorStateRef.current
        if (canApplyDocumentTargetMoveResolution(currentState, {
            requestKey,
            workspace,
            previousRange
          })) {
          sourceCommands.insertText('<')
        }
      })
  }

  return {
    resolveDocumentTargetMove,
    resolveDocumentTargetMoveFromState,
    resolveDocumentSelectionMove,
    resolveDocumentDeletion,
    toggleDocumentInlineStyle,
    resolveLabelAttachTrigger
  }
}
