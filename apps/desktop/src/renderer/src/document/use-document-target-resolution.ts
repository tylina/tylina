import { useRef } from 'react'
import type { Dispatch, MutableRefObject, SetStateAction } from 'react'
import type { DocumentTarget } from '@tylina/document-intelligence'

import type { TylinaApi } from '../../../shared/document-intelligence'
import {
  applyDocumentDeletionTargetResolution,
  applyDocumentDeletionBoundaryAnchor,
  applyDocumentPlaceholderAnchorRange,
  applyDocumentSelectionMove,
  applyDocumentStructureSelectionReturnMove,
  applyResolvedDocumentSelectionMove,
  applyDocumentTargetMoveIntent,
  applySelectedRenderedSelectionBoxes,
  applySelectedSourceRange,
  canApplyDocumentEditTargetResolution,
  canApplyDocumentTargetMoveResolution,
  createDocumentCaretMoveTargetRange,
  createDocumentDeletionTargetContext,
  createDocumentDeletionTargetProbeRange,
  createDocumentOpenEndedExitSourceRange,
  createDocumentSourceTargetBoundaryAnchorRange,
  createDocumentSelectionMoveTargetRange,
  createDocumentTargetMoveContext,
  createDocumentTargetMoveIntent,
  createDocumentTargetMoveWorkspace,
  createCompileErrorSummary,
  createEditorCompileRequestKey,
  createSourceSelectionForRange,
  markEditorCompileFailed,
  type DocumentArrowDirection,
  type DocumentDeletionGranularity,
  type DocumentDeletionDirection,
  type DocumentMoveGranularity,
  type EditorState
} from '../editor/state'
import { isSameSourceRange } from '../editor/source-range'
import type { DocumentSourceCommands } from '../editor/source-repository/document-source-commands'
import {
  createDocumentSourceDeletionEdit,
  type DocumentSourceDeletionEdit
} from '../editor/source-repository/document-source-deletion'
import {
  createLabelAttachTargetSourceLensDraft,
  type SourceLensDraft
} from '../source-lens/model'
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

type DocumentTargetResolutionProvider = Pick<
  TylinaApi['documentIntelligence'],
  | 'documentTargetForSourceOffset'
  | 'labelAttachTargetForSourceOffset'
  | 'prepareSourceEdit'
  | 'renderedSelectionBoxesForSourceRange'
  | 'validateWorkspace'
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
  toggleDocumentInlineStyle(style: 'strong' | 'emph' | 'raw'): void
  resolveLabelAttachTrigger(): void
}

export function useDocumentTargetResolution({
  documentIntelligence,
  editorStateRef,
  setEditorState,
  sourceCommands,
  hasSourceLens,
  openSourceLensDraft,
  openDocumentPrefixForBoundaryMove,
  openDocumentPrefixForMove,
  onDocumentTargetResolved
}: {
  documentIntelligence: DocumentTargetResolutionProvider | undefined
  editorStateRef: MutableRefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  sourceCommands: DocumentSourceCommands
  hasSourceLens(): boolean
  openSourceLensDraft(triggerDraft: SourceLensDraft): void
  openDocumentPrefixForBoundaryMove?: (
    candidateRange: NonNullable<EditorState['selectedSourceRange']>,
    direction: DocumentArrowDirection
  ) => boolean
  openDocumentPrefixForMove?: (
    candidateRange: NonNullable<EditorState['selectedSourceRange']>,
    target: DocumentTarget | null
  ) => boolean
  onDocumentTargetResolved?(target: DocumentTarget | null): void
}): DocumentTargetResolutionController {
  const commandQueueRef = useRef<Array<(onSettled: () => void) => void>>([])
  const isCommandRunningRef = useRef(false)

  function updateEditorStateSynchronously(update: (state: EditorState) => EditorState): void {
    const currentState = editorStateRef.current
    const nextState = update(currentState)
    if (nextState === currentState) {
      return
    }
    editorStateRef.current = nextState
    setEditorState(nextState)
  }

  function enqueueDocumentCommand(command: (onSettled: () => void) => void): void {
    commandQueueRef.current.push(command)
    runNextDocumentCommand()
  }

  function runNextDocumentCommand(): void {
    if (isCommandRunningRef.current) {
      return
    }
    const command = commandQueueRef.current.shift()
    if (!command) {
      return
    }

    isCommandRunningRef.current = true
    command(() => {
      isCommandRunningRef.current = false
      window.setTimeout(runNextDocumentCommand, 0)
    })
  }

  function cancelPendingDocumentCommands(): void {
    commandQueueRef.current = []
  }

  function cancelDocumentCommandForSourceLens(onSettled?: () => void): boolean {
    if (!hasSourceLens()) return false
    cancelPendingDocumentCommands()
    onSettled?.()
    return true
  }

  function resolveDocumentTargetMove(
    direction: DocumentArrowDirection,
    granularity: DocumentMoveGranularity = 'character'
  ): void {
    enqueueDocumentCommand((onSettled) => {
      resolveDocumentTargetMoveFromState(
        editorStateRef.current,
        direction,
        granularity,
        onSettled
      )
    })
  }

  function resolveDocumentTargetMoveFromState(
    sourceState: EditorState,
    direction: DocumentArrowDirection,
    granularity: DocumentMoveGranularity = 'character',
    onSettled?: () => void
  ): void {
    if (cancelDocumentCommandForSourceLens(onSettled)) return
    const openEndedRange = createDocumentOpenEndedExitSourceRange(sourceState, direction)
    if (documentIntelligence && openEndedRange) {
      const source = sourceState.workspace.files[openEndedRange.filePath]?.contents
      if (source !== undefined) {
        const workspace = createDocumentTargetMoveWorkspace(sourceState)
        const requestKey = createEditorCompileRequestKey(sourceState)
        const replacement = source.slice(
          openEndedRange.start.offset,
          openEndedRange.end.offset
        )

        void documentIntelligence
          .prepareSourceEdit({
            workspace,
            filePath: openEndedRange.filePath,
            startOffset: openEndedRange.start.offset,
            endOffset: openEndedRange.end.offset,
            replacement
          })
          .then((plan) => {
            if (cancelDocumentCommandForSourceLens(onSettled)) return
            if (!canApplyDocumentEditTargetResolution(editorStateRef.current, {
              requestKey,
              workspace,
              previousRange: openEndedRange
            })) {
              cancelPendingDocumentCommands()
              onSettled?.()
              return
            }

            if (plan.replacement !== replacement) {
              sourceCommands.replaceSelection(plan.replacement)
              onSettled?.()
              return
            }

            resolveDocumentTargetMoveAfterPlanning(
              editorStateRef.current,
              direction,
              granularity,
              onSettled
            )
          })
          .catch(() => {
            if (cancelDocumentCommandForSourceLens(onSettled)) return
            if (!canApplyDocumentEditTargetResolution(editorStateRef.current, {
              requestKey,
              workspace,
              previousRange: openEndedRange
            })) {
              cancelPendingDocumentCommands()
              onSettled?.()
              return
            }
            resolveDocumentTargetMoveAfterPlanning(
              sourceState,
              direction,
              granularity,
              onSettled
            )
          })
        return
      }
    }

    resolveDocumentTargetMoveAfterPlanning(
      sourceState,
      direction,
      granularity,
      onSettled
    )
  }

  function resolveDocumentTargetMoveAfterPlanning(
    sourceState: EditorState,
    direction: DocumentArrowDirection,
    granularity: DocumentMoveGranularity,
    onSettled?: () => void
  ): void {
    const boundaryCandidateRange = createDocumentCaretMoveTargetRange(
      sourceState,
      direction,
      granularity
    )
    if (
      boundaryCandidateRange &&
      openDocumentPrefixForBoundaryMove?.(boundaryCandidateRange, direction)
    ) {
      onSettled?.()
      return
    }

    const boundaryAnchorRange = createDocumentSourceTargetBoundaryAnchorRange(
      sourceState,
      direction
    )
    if (boundaryAnchorRange) {
      updateEditorStateSynchronously((currentState) =>
        applyDocumentTargetMoveIntent(currentState, {
          kind: 'placeholder-anchor',
          range: boundaryAnchorRange
        }) ?? currentState
      )
      onSettled?.()
      return
    }

    const returnState = applyDocumentStructureSelectionReturnMove(sourceState, direction)
    if (returnState) {
      updateEditorStateSynchronously((currentState) =>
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
        if (cancelDocumentCommandForSourceLens()) return
        const currentState = editorStateRef.current
        if (!canApplyDocumentTargetMoveResolution(currentState, {
          requestKey,
          workspace,
          previousRange
        })) {
          cancelPendingDocumentCommands()
          return
        }
        if (openDocumentPrefixForMove?.(candidateRange, target)) {
          return
        }
        onDocumentTargetResolved?.(target)
        updateEditorStateSynchronously((currentState) => {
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
    enqueueDocumentCommand((onSettled) => {
      resolveDocumentSelectionMoveNow(direction, granularity, onSettled)
    })
  }

  function resolveDocumentSelectionMoveNow(
    direction: DocumentArrowDirection,
    granularity: DocumentMoveGranularity,
    onSettled: () => void
  ): void {
    if (cancelDocumentCommandForSourceLens(onSettled)) return
    const sourceState = editorStateRef.current
    if (!documentIntelligence) {
      updateEditorStateSynchronously((state) =>
        applyDocumentSelectionMove(state, direction, granularity)
      )
      onSettled()
      return
    }

    const candidateRange = createDocumentSelectionMoveTargetRange(
      sourceState,
      direction,
      granularity
    )
    if (!candidateRange) {
      onSettled()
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
        if (cancelDocumentCommandForSourceLens()) return
        updateEditorStateSynchronously((currentState) => {
          if (!canApplyDocumentTargetMoveResolution(currentState, {
            requestKey,
            workspace,
            previousRange
          })) {
            cancelPendingDocumentCommands()
            return currentState
          }
          return applyResolvedDocumentSelectionMove(currentState, direction, target)
        })
      })
      .catch(() => undefined)
      .finally(onSettled)
  }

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

  function toggleDocumentInlineStyle(style: 'strong' | 'emph' | 'raw'): void {
    const sourceState = editorStateRef.current
    const selectedRange = sourceState.selectedSourceRange
    if (!selectedRange) {
      return
    }
    if (!documentIntelligence) {
      sourceCommands.wrapSelection(style === 'strong' ? '*' : style === 'emph' ? '_' : '`')
      return
    }

    const workspace = createDocumentTargetMoveWorkspace(sourceState)
    const requestKey = createEditorCompileRequestKey(sourceState)
    const marker = style === 'strong' ? '*' : style === 'emph' ? '_' : '`'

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
        if (hasSourceLens()) return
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

        if (
          target?.paired?.kind === style &&
          selectedRange.start.offset === selectedRange.end.offset &&
          selectedRange.end.offset === target.paired.contentRange.end.offset
        ) {
          const exitRange = {
            filePath: target.range.filePath,
            start: { ...target.range.end },
            end: { ...target.range.end }
          }
          updateEditorStateSynchronously((currentState) =>
            canApplyDocumentEditTargetResolution(currentState, {
              requestKey,
              workspace,
              previousRange: selectedRange
            })
              ? applyDocumentPlaceholderAnchorRange(currentState, exitRange)
              : currentState
          )
          onDocumentTargetResolved?.({
            kind: 'text',
            range: exitRange,
            ...(target.paired.exitTextInputPlanning
              ? { textInputPlanning: true }
              : {})
          })
          return
        }

        sourceCommands.wrapSelection(marker)
      })
      .catch(() => {
        if (hasSourceLens()) return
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
        if (hasSourceLens()) return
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
        if (hasSourceLens()) return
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
