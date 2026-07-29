import type { MutableRefObject } from 'react'

import type { TylinaApi } from '../../../shared/document-intelligence'
import {
  applyDocumentDeletionBoundaryAnchor,
  applyDocumentDeletionTargetResolution,
  applyDocumentTargetMoveIntent,
  applySelectedRenderedSelectionBoxes,
  applySelectedSourceRange,
  canApplyDocumentEditTargetResolution,
  createCompileErrorSummary,
  createDocumentDeletionTargetContext,
  createDocumentDeletionTargetProbeRange,
  createDocumentTargetMoveWorkspace,
  createEditorCompileRequestKey,
  createSourceSelectionForRange,
  markEditorCompileFailed,
  type DocumentDeletionDirection,
  type DocumentDeletionGranularity,
  type EditorState
} from '../editor/state'
import { isSameSourceRange } from '../editor/source-range'
import type { DocumentSourceCommands } from '../editor/source-repository/document-source-commands'
import {
  createDocumentSourceDeletionEdit,
  type DocumentSourceDeletionEdit
} from '../editor/source-repository/document-source-deletion'
import type { SourceLensDraft } from '../source-lens/model'
import {
  createDocumentDeletionFailureLensDraft,
  createDocumentDeletionFallbackAnchorBoxes,
  createDocumentDeletionValidationWorkspace,
  sourceRangeForDocumentDeletionFailure
} from './document-deletion-preflight'
import {
  measureDocumentInteraction,
  measureDocumentInteractionPromise
} from './document-interaction-performance'

type DocumentDeletionResolutionProvider = Pick<
  TylinaApi['documentIntelligence'],
  | 'documentTargetForSourceOffset'
  | 'renderedSelectionBoxesForSourceRange'
  | 'validateWorkspace'
>

export function createDocumentDeletionResolver({
  documentIntelligence,
  editorStateRef,
  sourceCommands,
  hasSourceLens,
  openSourceLensDraft,
  enqueueDocumentCommand,
  cancelPendingDocumentCommands,
  cancelDocumentCommandForSourceLens,
  updateEditorStateSynchronously
}: {
  documentIntelligence: DocumentDeletionResolutionProvider | undefined
  editorStateRef: MutableRefObject<EditorState>
  sourceCommands: DocumentSourceCommands
  hasSourceLens(): boolean
  openSourceLensDraft(triggerDraft: SourceLensDraft): void
  enqueueDocumentCommand(command: (onSettled: () => void) => void): void
  cancelPendingDocumentCommands(): void
  cancelDocumentCommandForSourceLens(onSettled?: () => void): boolean
  updateEditorStateSynchronously(update: (state: EditorState) => EditorState): void
}): (
  direction: DocumentDeletionDirection,
  granularity?: DocumentDeletionGranularity
) => void {
  function resolveDocumentDeletion(
    direction: DocumentDeletionDirection,
    granularity: DocumentDeletionGranularity = 'character'
  ): void {
    enqueueDocumentCommand((onSettled) => {
      resolveDocumentDeletionNow(direction, granularity, onSettled)
    })
  }

  function resolveDocumentDeletionNow(
    direction: DocumentDeletionDirection,
    granularity: DocumentDeletionGranularity,
    onSettled: () => void
  ): void {
    if (cancelDocumentCommandForSourceLens(onSettled)) return
    if (!documentIntelligence) {
      onSettled()
      return
    }

    const sourceState = editorStateRef.current
    const deletionEdit = createDeletionEditForState(sourceState, direction, granularity)
    if (!deletionEdit) {
      const boundaryState = applyDocumentDeletionBoundaryAnchor(sourceState, direction)
      if (boundaryState) {
        updateEditorStateSynchronously((currentState) =>
          applyDocumentDeletionBoundaryAnchor(currentState, direction) ?? currentState
        )
      }
      onSettled()
      return
    }

    if (
      sourceState.selectedSourceRange &&
      sourceState.selectedSourceRange.start.offset !==
        sourceState.selectedSourceRange.end.offset
    ) {
      void validateAndApplyDocumentDeletion({
        sourceState,
        edit: deletionEdit,
        apply: () => sourceCommands.delete(direction, granularity)
      }).finally(onSettled)
      return
    }

    const probeRange = createDocumentDeletionTargetProbeRange(sourceState, direction)
    const context = createDocumentDeletionTargetContext(sourceState, direction)
    if (!probeRange || !context || !sourceState.selectedSourceRange) {
      void validateAndApplyDocumentDeletion({
        sourceState,
        edit: deletionEdit,
        apply: () => sourceCommands.delete(direction, granularity)
      }).finally(onSettled)
      return
    }

    const workspace = createDocumentTargetMoveWorkspace(sourceState)
    const requestKey = createEditorCompileRequestKey(sourceState)
    const previousRange = sourceState.selectedSourceRange

    void measureDocumentInteractionPromise(
      window.__tylinaDocumentInteractionPerformanceObserver,
      'deletion-target-query',
      () => documentIntelligence.documentTargetForSourceOffset({
        workspace,
        filePath: sourceState.selectedSourceRange!.filePath,
        offset: probeRange.start.offset,
        context
      })
    )
      .then((target) => {
        if (cancelDocumentCommandForSourceLens()) return
        const currentState = editorStateRef.current
        if (!canApplyDocumentEditTargetResolution(currentState, {
          requestKey,
          workspace,
          previousRange
        })) {
          cancelPendingDocumentCommands()
          return
        }
        if (
          target?.kind === 'text' &&
          previousRange.start.offset === previousRange.end.offset &&
          previousRange.filePath === target.range.filePath &&
          target.range.start.offset < target.range.end.offset &&
          target.range.start.offset <=
            Math.min(previousRange.start.offset, probeRange.start.offset) &&
          Math.max(previousRange.start.offset, probeRange.start.offset) <=
            target.range.end.offset
        ) {
          const atomicTextEdit = createDeletionEditForRange(currentState, target.range)
          return atomicTextEdit
            ? validateAndApplyDocumentDeletion({
                sourceState: currentState,
                edit: atomicTextEdit,
                apply: () => sourceCommands.deleteRange(target.range)
              })
            : undefined
        }
        if (!target || target.kind === 'text') {
          return validateAndApplyDocumentDeletion({
            sourceState: currentState,
            edit: deletionEdit,
            apply: () => sourceCommands.delete(direction, granularity)
          })
        }

        if (
          target.paired &&
          target.paired.contentRange.start.offset === target.paired.contentRange.end.offset &&
          isSameSourceRange(previousRange, target.paired.contentRange)
        ) {
          const pairEdit = createDeletionEditForRange(currentState, target.range)
          return pairEdit
            ? validateAndApplyDocumentDeletion({
                sourceState: currentState,
                edit: pairEdit,
                apply: () => sourceCommands.deleteRange(target.range)
              })
            : undefined
        }

        if (
          target.paired &&
          previousRange.start.offset === previousRange.end.offset &&
          previousRange.filePath === target.paired.contentRange.filePath &&
          (
            direction === 'backspace'
              ? previousRange.start.offset === target.paired.contentRange.end.offset &&
                probeRange.start.offset === target.paired.contentRange.start.offset
              : previousRange.start.offset === target.paired.contentRange.start.offset &&
                probeRange.start.offset === target.paired.contentRange.end.offset
          )
        ) {
          const pairEdit = createDeletionEditForRange(currentState, target.range)
          return pairEdit
            ? validateAndApplyDocumentDeletion({
                sourceState: currentState,
                edit: pairEdit,
                apply: () => sourceCommands.deleteRange(target.range)
              })
            : undefined
        }

        if (target.paired) {
          const contentBoundary = direction === 'backspace'
            ? target.paired.contentRange.start
            : target.paired.contentRange.end
          const pairBoundary = direction === 'backspace'
            ? target.range.start
            : target.range.end
          const isAtProtectedContentBoundary =
            previousRange.start.offset === previousRange.end.offset &&
            previousRange.filePath === target.range.filePath &&
            previousRange.start.offset === contentBoundary.offset

          if (isAtProtectedContentBoundary) {
            const boundaryRange = {
              filePath: target.range.filePath,
              start: { ...pairBoundary },
              end: { ...pairBoundary }
            }
            updateEditorStateSynchronously((currentState) => {
              if (!canApplyDocumentEditTargetResolution(currentState, {
                requestKey,
                workspace,
                previousRange
              })) {
                return currentState
              }

              return applyDocumentTargetMoveIntent(currentState, {
                kind: 'placeholder-anchor',
                range: boundaryRange
              }) ?? currentState
            })
            return
          }
        }

        updateEditorStateSynchronously((currentState) => {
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
      .catch((error) =>
        reportDocumentDeletionProviderError({
          error,
          requestKey,
          workspace,
          previousRange
        })
      )
      .finally(onSettled)
  }

  function validateAndApplyDocumentDeletion({
    sourceState,
    edit,
    apply
  }: {
    sourceState: EditorState
    edit: DocumentSourceDeletionEdit
    apply(): void
  }): Promise<void> {
    if (!documentIntelligence || !sourceState.selectedSourceRange) {
      return Promise.resolve()
    }

    const workspace = createDocumentTargetMoveWorkspace(sourceState)
    const validationWorkspace = createDocumentDeletionValidationWorkspace({
      workspace,
      filePath: sourceState.selectedSourceRange.filePath,
      edit
    })
    if (!validationWorkspace) return Promise.resolve()

    const requestKey = createEditorCompileRequestKey(sourceState)
    const previousRange = sourceState.selectedSourceRange
    return measureDocumentInteractionPromise(
      window.__tylinaDocumentInteractionPerformanceObserver,
      'deletion-validation-query',
      () => documentIntelligence.validateWorkspace({ workspace: validationWorkspace })
    ).then(
      (validation) => {
        if (cancelDocumentCommandForSourceLens()) return
        if (!canApplyDocumentEditTargetResolution(editorStateRef.current, {
          requestKey,
          workspace,
          previousRange
        })) {
          cancelPendingDocumentCommands()
          return
        }
        if (validation.valid) {
          measureDocumentInteraction(
            window.__tylinaDocumentInteractionPerformanceObserver,
            'deletion-apply',
            apply
          )
          return
        }
        cancelPendingDocumentCommands()
        return openDocumentDeletionFailureLens({
          sourceState,
          edit,
          requestKey,
          workspace,
          previousRange
        })
      },
      (error) =>
        reportDocumentDeletionProviderError({
          error,
          requestKey,
          workspace,
          previousRange
        })
    )
  }

  async function openDocumentDeletionFailureLens({
    sourceState,
    edit,
    requestKey,
    workspace,
    previousRange
  }: {
    sourceState: EditorState
    edit: DocumentSourceDeletionEdit
    requestKey: string
    workspace: ReturnType<typeof createDocumentTargetMoveWorkspace>
    previousRange: NonNullable<EditorState['selectedSourceRange']>
  }): Promise<void> {
    if (!documentIntelligence) return
    if (cancelDocumentCommandForSourceLens()) return
    const failureRange = sourceRangeForDocumentDeletionFailure({ state: sourceState, edit })
    if (!failureRange) return

    const fallbackBoxes = createDocumentDeletionFallbackAnchorBoxes(sourceState)
    let anchorBoxes = fallbackBoxes
    try {
      const resolvedBoxes = await documentIntelligence.renderedSelectionBoxesForSourceRange({
        workspace,
        filePath: failureRange.filePath,
        startOffset: failureRange.start.offset,
        endOffset: failureRange.end.offset
      })
      if (resolvedBoxes.length > 0) anchorBoxes = resolvedBoxes
    } catch {
      // The existing rendered caret or selection remains a valid Lens anchor.
    }

    if (cancelDocumentCommandForSourceLens()) return
    if (!canApplyDocumentEditTargetResolution(editorStateRef.current, {
      requestKey,
      workspace,
      previousRange
    })) {
      cancelPendingDocumentCommands()
      return
    }
    const draft = createDocumentDeletionFailureLensDraft({
      state: sourceState,
      edit,
      anchorBoxes
    })
    if (!draft) return

    updateEditorStateSynchronously((currentState) => {
      if (!canApplyDocumentEditTargetResolution(currentState, {
        requestKey,
        workspace,
        previousRange
      })) {
        return currentState
      }
      const selectedState = applySelectedSourceRange(currentState, draft.range)
      return anchorBoxes.length > 0
        ? applySelectedRenderedSelectionBoxes(selectedState, anchorBoxes)
        : selectedState
    })
    cancelPendingDocumentCommands()
    openSourceLensDraft(draft)
  }

  function reportDocumentDeletionProviderError({
    error,
    requestKey,
    workspace,
    previousRange
  }: {
    error: unknown
    requestKey: string
    workspace: ReturnType<typeof createDocumentTargetMoveWorkspace>
    previousRange: NonNullable<EditorState['selectedSourceRange']>
  }): void {
    cancelPendingDocumentCommands()
    if (hasSourceLens()) return
    updateEditorStateSynchronously((currentState) => {
      if (!canApplyDocumentEditTargetResolution(currentState, {
        requestKey,
        workspace,
        previousRange
      })) {
        return currentState
      }
      return markEditorCompileFailed(currentState, createCompileErrorSummary(error))
    })
  }

  return resolveDocumentDeletion
}

function createDeletionEditForState(
  state: EditorState,
  direction: DocumentDeletionDirection,
  granularity: DocumentDeletionGranularity
): DocumentSourceDeletionEdit | null {
  const selectedRange = state.selectedSourceRange
  if (!selectedRange) return null
  const source = state.workspace.files[selectedRange.filePath]?.contents
  if (source === undefined) return null
  const selection = createSourceSelectionForRange({
    source,
    mainFilePath: selectedRange.filePath,
    selectedSourceRange: selectedRange
  })
  if (!selection) return null

  return createDocumentSourceDeletionEdit({
    source,
    selection,
    direction,
    granularity
  })
}

function createDeletionEditForRange(
  state: EditorState,
  range: NonNullable<EditorState['selectedSourceRange']>
): DocumentSourceDeletionEdit | null {
  const source = state.workspace.files[range.filePath]?.contents
  if (source === undefined) return null
  return createSourceSelectionForRange({
    source,
    mainFilePath: range.filePath,
    selectedSourceRange: range
  })
}
