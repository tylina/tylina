import { useRef } from 'react'
import type { Dispatch, MutableRefObject, SetStateAction } from 'react'
import {
  encodeDocumentLiteralInput,
  type DocumentTarget
} from '@tylina/document-intelligence'

import {
  applyDocumentPlaceholderAnchorRange,
  applyDocumentSelectionMove,
  applyDocumentStructureSelectionReturnMove,
  applyResolvedDocumentSelectionMove,
  applyDocumentTargetMoveIntent,
  canApplyDocumentEditTargetResolution,
  canApplyDocumentTargetMoveResolution,
  createSourceSelectionForRange,
  createDocumentCaretMoveTargetRange,
  createDocumentOpenEndedExitSourceRange,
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
import type { DocumentSourceCommands } from '../editor/source-repository/document-source-commands'
import { isSameSourceRange } from '../editor/source-range'
import {
  validateDocumentSourceCommandCandidate
} from '../editor/source-repository/document-source-candidate'
import {
  createLabelAttachTargetSourceLensDraft,
  type SourceLensDraft
} from '../source-lens/model'
import {
  DocumentCommandQueue,
  type DocumentCommandCancellation,
  type DocumentCommandRetention
} from './document-command-queue'
import { createDocumentDeletionResolver } from './document-deletion-resolution'
import { prepareDocumentOpenEndedExit } from './document-open-ended-exit'
import {
  applyResolvedDocumentVisualNavigation,
  createDocumentVisualNavigationPreference,
  createDocumentVisualNavigationRequest,
  resolveDocumentVisualNavigationResult,
  type DocumentVisualNavigationRequest
} from './document-visual-navigation'
import { resolveDocumentTargetAnchorBoxes } from './document-target-anchor-resolution'
import type {
  DocumentTargetResolutionController,
  DocumentTargetResolutionProvider
} from './document-target-resolution-types'
import type { DocumentRenderedPositionPreference } from './use-rendered-source-feedback'

export type { DocumentTargetResolutionController } from './document-target-resolution-types'

export function useDocumentTargetResolution({
  documentIntelligence,
  editorStateRef,
  setEditorState,
  renderedPositionPreferenceRef,
  presentedDocumentFeedbackRef,
  sourceCommands,
  hasSourceLens,
  hasDocumentPreamble = () => false,
  openSourceLensDraft,
  openDocumentPreambleForBoundaryMove,
  openDocumentPreambleForMove,
  onDocumentTargetResolved,
  commandQueue: sharedCommandQueue
}: {
  documentIntelligence: DocumentTargetResolutionProvider | undefined
  editorStateRef: MutableRefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  renderedPositionPreferenceRef?: MutableRefObject<DocumentRenderedPositionPreference | null>
  presentedDocumentFeedbackRef?: MutableRefObject<{
    positions: EditorState['selectedRenderedPositions']
    selectionBoxes: EditorState['selectedRenderedSelectionBoxes']
  }>
  sourceCommands: DocumentSourceCommands
  hasSourceLens(): boolean
  hasDocumentPreamble?(): boolean
  openSourceLensDraft(triggerDraft: SourceLensDraft): void
  openDocumentPreambleForBoundaryMove?: (
    candidateRange: NonNullable<EditorState['selectedSourceRange']>,
    direction: DocumentArrowDirection
  ) => boolean
  openDocumentPreambleForMove?: (
    candidateRange: NonNullable<EditorState['selectedSourceRange']>,
    target: DocumentTarget | null
  ) => boolean
  onDocumentTargetResolved?(target: DocumentTarget | null): void
  commandQueue?: DocumentCommandQueue
}): DocumentTargetResolutionController {
  const fallbackRenderedPositionPreferenceRef =
    useRef<DocumentRenderedPositionPreference | null>(null)
  const visualPositionPreferenceRef =
    renderedPositionPreferenceRef ?? fallbackRenderedPositionPreferenceRef
  const commandQueueRef = useRef<DocumentCommandQueue | null>(null)
  if (!commandQueueRef.current) {
    commandQueueRef.current = new DocumentCommandQueue((action) => {
      window.setTimeout(action, 0)
    })
  }
  const commandQueue = sharedCommandQueue ?? commandQueueRef.current
  const hasSourceSurface = (): boolean => hasSourceLens() || hasDocumentPreamble()

  function updateEditorStateSynchronously(update: (state: EditorState) => EditorState): void {
    const currentState = editorStateRef.current
    const nextState = update(currentState)
    if (nextState === currentState) {
      return
    }
    editorStateRef.current = nextState
    setEditorState(nextState)
  }

  function enqueueDocumentCommand(
    command: (onSettled: () => void) => void,
    cancel?: (reason: DocumentCommandCancellation) => void,
    retention: DocumentCommandRetention = {}
  ): void {
    commandQueue.enqueue(command, cancel, retention)
  }

  function cancelPendingDocumentCommands(
    reason: DocumentCommandCancellation = 'explicit'
  ): void {
    commandQueue.cancelPending(reason)
  }

  function cancelDocumentCommandForSourceLens(onSettled?: () => void): boolean {
    if (!hasSourceSurface()) return false
    cancelPendingDocumentCommands('source-lens')
    onSettled?.()
    return true
  }

  function hasPendingDocumentAction(): boolean {
    return commandQueue.isPending()
  }

  function runAfterPendingDocumentCommands(
    action: () => unknown,
    onSourceLens?: () => unknown
  ): void {
    enqueueDocumentCommand((onSettled) => {
      if (hasSourceSurface() && !onSourceLens) {
        cancelPendingDocumentCommands('source-lens')
        onSettled()
        return
      }
      const settle = (): void => {
        onSettled()
      }
      try {
        const result = hasSourceSurface() ? onSourceLens?.() : action()
        if (
          result &&
          typeof (result as PromiseLike<unknown>).then === 'function'
        ) {
          void Promise.resolve(result).then(settle, settle)
          return
        }
      } catch {
        settle()
        return
      }
      settle()
    }, undefined, {
      dependencyFailure: Boolean(onSourceLens),
      sourceLens: Boolean(onSourceLens)
    })
  }

  const resolveDocumentDeletion = createDocumentDeletionResolver({
    documentIntelligence,
    editorStateRef,
    presentedDocumentFeedbackRef,
    sourceCommands,
    hasSourceLens: hasSourceSurface,
    openSourceLensDraft,
    enqueueDocumentCommand,
    cancelPendingDocumentCommands,
    cancelDocumentCommandForSourceLens,
    updateEditorStateSynchronously
  })

  function resolveDocumentTargetMove(
    direction: DocumentArrowDirection,
    granularity: DocumentMoveGranularity = 'character',
    afterSettled?: () => void,
    onSourceLens?: () => unknown
  ): void {
    enqueueDocumentCommand((onSettled) => {
      if (hasSourceSurface() && onSourceLens) {
        try { onSourceLens() } finally { afterSettled?.(); onSettled() }
        return
      }
      resolveDocumentTargetMoveNow(
        editorStateRef.current,
        direction,
        granularity,
        () => {
          afterSettled?.()
          onSettled()
        }
      )
    }, () => afterSettled?.(), { sourceLens: Boolean(onSourceLens) })
  }

  function resolveDocumentTargetMoveNow(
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
        void prepareDocumentOpenEndedExit({
          provider: documentIntelligence,
          workspace,
          filePath: openEndedRange.filePath,
          source,
          startOffset: openEndedRange.start.offset,
          endOffset: openEndedRange.end.offset
        })
          .then((result) => {
            if (cancelDocumentCommandForSourceLens(onSettled)) return
            if (!canApplyDocumentEditTargetResolution(editorStateRef.current, {
              requestKey,
              workspace,
              previousRange: openEndedRange
            })) {
              cancelPendingDocumentCommands('dependency-failed')
              onSettled?.()
              return
            }

            if (result.kind === 'rejected') {
              cancelPendingDocumentCommands('dependency-failed')
              onSettled?.()
              return
            }
            if (result.kind === 'apply') {
              sourceCommands.applySourceCommandPlan({
                expectedSource: source,
                expectedSelection: {
                  start: openEndedRange.start.offset,
                  end: openEndedRange.end.offset
                },
                plan: result.plan
              })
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
              cancelPendingDocumentCommands('dependency-failed')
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
    const visualRequest =
      documentIntelligence &&
      typeof documentIntelligence.documentTargetForVisualNavigation === 'function'
        ? createDocumentVisualNavigationRequest(
            sourceState,
            direction,
            visualPositionPreferenceRef.current,
            granularity
          )
        : null
    if (visualRequest && documentIntelligence) {
      resolveDocumentVisualTargetMove(
        visualRequest,
        visualRequest.request.direction,
        granularity,
        onSettled
      )
      return
    }

    resolveDocumentSemanticTargetMove(
      sourceState,
      direction,
      granularity,
      onSettled
    )
  }

  function resolveDocumentSemanticTargetMove(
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
      openDocumentPreambleForBoundaryMove?.(boundaryCandidateRange, direction)
    ) {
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
    let settlementTransferred = false
    const resumeAfterRejectedAnchor = (
      currentState: EditorState,
      target: DocumentTarget | null
    ): boolean => {
      const recovery = currentState.documentAnchorPageCountRecovery
      if (
        !target ||
        target.kind !== 'text' ||
        !target.placeholderAnchor ||
        !recovery ||
        (recovery.direction !== undefined && recovery.direction !== direction) ||
        !isSameSourceRange(recovery.skippedRange, target.range) ||
        !isSameSourceRange(recovery.stableRange, previousRange)
      ) {
        return false
      }
      settlementTransferred = true
      resolveDocumentTargetMoveAfterPlanning(
        currentState,
        direction,
        granularity,
        onSettled
      )
      return true
    }

    void documentIntelligence
      .documentTargetForSourceOffset({
        workspace,
        filePath: candidateRange.filePath,
        offset: candidateRange.start.offset,
        context
      })
      .then(async (target) => {
        if (cancelDocumentCommandForSourceLens()) return
        const targetState = editorStateRef.current
        if (resumeAfterRejectedAnchor(targetState, target)) return
        if (!canApplyDocumentTargetMoveResolution(targetState, {
          requestKey,
          workspace,
          previousRange
        })) {
          cancelPendingDocumentCommands('dependency-failed')
          return
        }
        if (openDocumentPreambleForMove?.(candidateRange, target)) {
          return
        }
        const anchorBoxes = await resolveDocumentTargetAnchorBoxes({
          provider: documentIntelligence,
          workspace,
          state: targetState,
          target,
          returnRange: previousRange,
          presentedFeedback: presentedDocumentFeedbackRef?.current
        })
        if (!canApplyDocumentTargetMoveResolution(editorStateRef.current, {
          requestKey,
          workspace,
          previousRange
        })) {
          cancelPendingDocumentCommands('dependency-failed')
          return
        }
        onDocumentTargetResolved?.(target)
        updateEditorStateSynchronously((currentState) => {
          const intent = createDocumentTargetMoveIntent({
            candidateRange,
            direction,
            target
          })

          return intent
            ? applyDocumentTargetMoveIntent(currentState, intent, anchorBoxes) ?? currentState
            : currentState
        })
      })
      .catch(() => undefined)
      .finally(() => {
        if (!settlementTransferred) onSettled?.()
      })
  }

  function resolveDocumentVisualTargetMove(
    visualRequest: DocumentVisualNavigationRequest,
    direction: DocumentArrowDirection,
    granularity: DocumentMoveGranularity,
    onSettled?: () => void
  ): void {
    if (!documentIntelligence) {
      onSettled?.()
      return
    }
    const { request, request: { workspace }, previousRange } = visualRequest
    const requestKey = createEditorCompileRequestKey(editorStateRef.current)

    void resolveDocumentVisualNavigationResult({
      state: editorStateRef.current,
      visualRequest,
      query: (nextRequest) =>
        documentIntelligence.documentTargetForVisualNavigation(nextRequest),
      queryPositions: (nextRequest) =>
        documentIntelligence.renderedPositionsForSourceOffset(nextRequest)
    })
      .then((resolution) => {
        if (cancelDocumentCommandForSourceLens(onSettled)) return
        const currentState = editorStateRef.current
        if (!canApplyDocumentTargetMoveResolution(currentState, {
          requestKey,
          workspace,
          previousRange
        })) {
          cancelPendingDocumentCommands('dependency-failed')
          onSettled?.()
          return
        }
        if (!resolution) {
          resolveDocumentSemanticTargetMove(
            currentState,
            direction,
            granularity,
            onSettled
          )
          return
        }
        const canonicalResult = resolution.result
        if (openDocumentPreambleForMove?.(
          canonicalResult.target.range,
          canonicalResult.target
        )) {
          onSettled?.()
          return
        }

        onDocumentTargetResolved?.(canonicalResult.target)
        updateEditorStateSynchronously((currentState) => {
          const applied = applyResolvedDocumentVisualNavigation({
            state: currentState,
            previousRange,
            resolution,
            direction
          })
          visualPositionPreferenceRef.current = applied.preference
          return applied.state
        })
        onSettled?.()
      })
      .catch(() => {
        if (cancelDocumentCommandForSourceLens(onSettled)) return
        const currentState = editorStateRef.current
        if (!canApplyDocumentTargetMoveResolution(currentState, {
          requestKey,
          workspace,
          previousRange
        })) {
          cancelPendingDocumentCommands('dependency-failed')
          onSettled?.()
          return
        }
        resolveDocumentSemanticTargetMove(
          currentState,
          direction,
          granularity,
          onSettled
        )
      })
  }

  function resolveDocumentSelectionMove(
    direction: DocumentArrowDirection,
    granularity: DocumentMoveGranularity = 'character',
    onSourceLens?: () => unknown
  ): void {
    enqueueDocumentCommand((onSettled) => {
      if (hasSourceSurface() && onSourceLens) {
        try { onSourceLens() } finally { onSettled() }
        return
      }
      resolveDocumentSelectionMoveNow(direction, granularity, onSettled)
    }, undefined, { sourceLens: Boolean(onSourceLens) })
  }

  function resolveDocumentSelectionMoveNow(
    direction: DocumentArrowDirection,
    granularity: DocumentMoveGranularity,
    onSettled: () => void
  ): void {
    if (cancelDocumentCommandForSourceLens(onSettled)) return
    const sourceState = editorStateRef.current
    const visualRequest =
      documentIntelligence &&
      typeof documentIntelligence.documentTargetForVisualNavigation === 'function'
        ? createDocumentVisualNavigationRequest(
            sourceState,
            direction,
            visualPositionPreferenceRef.current,
            granularity,
            true
          )
        : null
    if (visualRequest) {
      resolveDocumentVisualSelectionMove(
        visualRequest,
        direction,
        granularity,
        onSettled
      )
      return
    }
    resolveDocumentSemanticSelectionMove(
      sourceState,
      direction,
      granularity,
      onSettled
    )
  }

  function resolveDocumentVisualSelectionMove(
    visualRequest: DocumentVisualNavigationRequest,
    direction: DocumentArrowDirection,
    granularity: DocumentMoveGranularity,
    onSettled: () => void
  ): void {
    if (!documentIntelligence) {
      resolveDocumentSemanticSelectionMove(
        editorStateRef.current,
        direction,
        granularity,
        onSettled
      )
      return
    }
    const { request, request: { workspace }, previousRange } = visualRequest
    const requestKey = createEditorCompileRequestKey(editorStateRef.current)

    void resolveDocumentVisualNavigationResult({
      state: editorStateRef.current,
      visualRequest,
      query: (nextRequest) =>
        documentIntelligence.documentTargetForVisualNavigation(nextRequest),
      queryPositions: (nextRequest) =>
        documentIntelligence.renderedPositionsForSourceOffset(nextRequest)
    })
      .then((resolution) => {
        if (cancelDocumentCommandForSourceLens(onSettled)) return
        const currentState = editorStateRef.current
        if (!canApplyDocumentTargetMoveResolution(currentState, {
          requestKey,
          workspace,
          previousRange
        })) {
          cancelPendingDocumentCommands('dependency-failed')
          onSettled()
          return
        }
        if (!resolution) {
          const boundaryCandidate = createDocumentSelectionMoveTargetRange(
            currentState,
            direction,
            granularity
          )
          if (boundaryCandidate && openDocumentPreambleForBoundaryMove?.(
            boundaryCandidate,
            direction
          )) {
            onSettled()
            return
          }
          resolveDocumentSemanticSelectionMove(
            currentState,
            direction,
            granularity,
            onSettled
          )
          return
        }
        const canonicalResult = resolution.result

        onDocumentTargetResolved?.(canonicalResult.target)
        updateEditorStateSynchronously((currentState) => {
          const nextState = applyResolvedDocumentSelectionMove(
            currentState,
            direction,
            canonicalResult.target
          )
          if (nextState !== currentState) {
            visualPositionPreferenceRef.current =
              createDocumentVisualNavigationPreference({
                state: nextState,
                workspace: resolution.workspace,
                result: canonicalResult
              })
          }
          return nextState
        })
        onSettled()
      })
      .catch(() => {
        if (cancelDocumentCommandForSourceLens(onSettled)) return
        const currentState = editorStateRef.current
        if (!canApplyDocumentTargetMoveResolution(currentState, {
          requestKey,
          workspace,
          previousRange
        })) {
          cancelPendingDocumentCommands('dependency-failed')
          onSettled()
          return
        }
        resolveDocumentSemanticSelectionMove(
          currentState,
          direction,
          granularity,
          onSettled
        )
      })
  }

  function resolveDocumentSemanticSelectionMove(
    sourceState: EditorState,
    direction: DocumentArrowDirection,
    granularity: DocumentMoveGranularity,
    onSettled: () => void
  ): void {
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
        if (!target) {
          cancelPendingDocumentCommands('dependency-failed')
          return
        }
        const currentState = editorStateRef.current
        if (!canApplyDocumentTargetMoveResolution(currentState, {
          requestKey,
          workspace,
          previousRange
        })) {
          cancelPendingDocumentCommands('dependency-failed')
          return
        }
        if (openDocumentPreambleForMove?.(candidateRange, target)) return
        updateEditorStateSynchronously((state) =>
          applyResolvedDocumentSelectionMove(state, direction, target))
      })
      .catch(() => {
        cancelPendingDocumentCommands('dependency-failed')
      })
      .finally(onSettled)
  }

  async function toggleDocumentInlineStyle(
    style: 'strong' | 'emph' | 'raw'
  ): Promise<void> {
    const sourceState = editorStateRef.current
    const selectedRange = sourceState.selectedSourceRange
    if (!selectedRange || !documentIntelligence || hasSourceLens()) {
      return
    }

    const workspace = createDocumentTargetMoveWorkspace(sourceState)
    const source = workspace.files[selectedRange.filePath]?.contents
    if (source === undefined) {
      return
    }

    const selection = createSourceSelectionForRange({
      source,
      mainFilePath: selectedRange.filePath,
      selectedSourceRange: selectedRange
    })
    if (!selection) {
      return
    }

    const requestKey = createEditorCompileRequestKey(sourceState)

    if (selection.start === selection.end) {
      const target = await documentIntelligence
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
        .catch(() => null)
      if (
        hasSourceLens() ||
        !canApplyDocumentEditTargetResolution(editorStateRef.current, {
          requestKey,
          workspace,
          previousRange: selectedRange
        })
      ) {
        return
      }

      const inlineMarkup = target?.inlineMarkups?.find(
        (markup) => markup.kind === style
      )
      if (
        inlineMarkup &&
        selectedRange.end.offset === inlineMarkup.contentRange.end.offset
      ) {
        const exitRange = {
          filePath: inlineMarkup.range.filePath,
          start: { ...inlineMarkup.range.end },
          end: { ...inlineMarkup.range.end }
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
          ...(inlineMarkup.exitTextInputPlanning
            ? { textInputPlanning: true }
            : {})
        })
        return
      }
    }

    const command = style === 'strong'
      ? 'toggleStrong'
      : style === 'emph'
        ? 'toggleEmphasis'
        : 'toggleRaw'
    const plan = await documentIntelligence.prepareSourceCommand({
      source,
      startOffset: selection.start,
      endOffset: selection.end,
      command
    }).catch(() => null)
    if (
      !plan ||
      hasSourceLens() ||
      !canApplyDocumentEditTargetResolution(editorStateRef.current, {
        requestKey,
        workspace,
        previousRange: selectedRange
      })
    ) {
      return
    }

    const candidate = await validateDocumentSourceCommandCandidate({
      provider: documentIntelligence,
      workspace,
      filePath: selectedRange.filePath,
      expectedSource: source,
      plan
    })
    if (!candidate) return
    if (
      hasSourceLens() ||
      !canApplyDocumentEditTargetResolution(editorStateRef.current, {
        requestKey,
        workspace,
        previousRange: selectedRange
      })
    ) {
      return
    }

    sourceCommands.applySourceCommandPlan({
      expectedSource: source,
      expectedSelection: selection,
      plan
    })
  }

  async function resolveLabelAttachTrigger(): Promise<void> {
    if (!documentIntelligence) {
      sourceCommands.insertText(encodeDocumentLiteralInput('<'))
      return
    }

    const sourceState = editorStateRef.current
    const selectedRange = sourceState.selectedSourceRange
    if (!selectedRange || selectedRange.start.offset !== selectedRange.end.offset) {
      sourceCommands.insertText(encodeDocumentLiteralInput('<'))
      return
    }

    const workspace = createDocumentTargetMoveWorkspace(sourceState)
    const requestKey = createEditorCompileRequestKey(sourceState)
    const previousRange = selectedRange

    await documentIntelligence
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
          sourceCommands.insertText(encodeDocumentLiteralInput('<'))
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
          sourceCommands.insertText(encodeDocumentLiteralInput('<'))
        }
      })
  }

  return {
    cancelPendingDocumentCommands,
    hasPendingDocumentAction,
    runAfterPendingDocumentCommands,
    resolveDocumentTargetMove,
    resolveDocumentSelectionMove,
    resolveDocumentDeletion,
    toggleDocumentInlineStyle,
    resolveLabelAttachTrigger
  }
}
