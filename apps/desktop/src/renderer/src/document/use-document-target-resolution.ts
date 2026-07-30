import { useRef } from 'react'
import type { Dispatch, MutableRefObject, SetStateAction } from 'react'
import {
  encodeDocumentLiteralInput,
  type DocumentTarget,
  type DocumentVisualTarget
} from '@tylina/document-intelligence'

import type { TylinaApi } from '../../../shared/document-intelligence'
import {
  applyDocumentPlaceholderAnchorRange,
  applyDocumentSelectionMove,
  applyDocumentStructureSelectionReturnMove,
  applyResolvedDocumentSelectionMove,
  applyDocumentTargetMoveIntent,
  applySelectedSourceRange,
  canApplyDocumentEditTargetResolution,
  canApplyDocumentTargetMoveResolution,
  createDocumentCaretMoveTargetRange,
  createDocumentOpenEndedExitSourceRange,
  createDocumentSourceTargetBoundaryAnchorRange,
  createDocumentSelectionMoveTargetRange,
  createDocumentTargetMoveContext,
  createDocumentTargetMoveIntent,
  createDocumentTargetMoveWorkspace,
  createEditorCompileRequestKey,
  restoreDocumentInlineMarkupTarget,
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
import { createDocumentDeletionResolver } from './document-deletion-resolution'
import {
  createDocumentVisualNavigationPreference,
  createDocumentVisualNavigationRequest,
  type DocumentVisualNavigationRequest
} from './document-visual-navigation'
import type { DocumentRenderedPositionPreference } from './use-rendered-source-feedback'

type DocumentTargetResolutionProvider = Pick<
  TylinaApi['documentIntelligence'],
  | 'documentTargetForSourceOffset'
  | 'documentTargetForVisualNavigation'
  | 'labelAttachTargetForSourceOffset'
  | 'prepareSourceEdit'
  | 'renderedSelectionBoxesForSourceRange'
  | 'validateWorkspace'
>

type PendingDocumentCommandCancellation =
  | 'explicit'
  | 'dependency-failed'
  | 'source-lens'

export interface DocumentTargetResolutionController {
  cancelPendingDocumentCommands(): void
  hasPendingDocumentAction(): boolean
  runAfterPendingDocumentCommands(
    action: () => unknown,
    onSourceLens?: () => unknown
  ): void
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
  toggleDocumentInlineStyle(style: 'strong' | 'emph' | 'raw'): Promise<void>
  resolveLabelAttachTrigger(): Promise<void>
}

export function useDocumentTargetResolution({
  documentIntelligence,
  editorStateRef,
  setEditorState,
  renderedPositionPreferenceRef,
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
  renderedPositionPreferenceRef?: MutableRefObject<DocumentRenderedPositionPreference | null>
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
  const fallbackRenderedPositionPreferenceRef =
    useRef<DocumentRenderedPositionPreference | null>(null)
  const visualPositionPreferenceRef =
    renderedPositionPreferenceRef ?? fallbackRenderedPositionPreferenceRef
  const commandQueueRef = useRef<Array<{
    run(onSettled: () => void): void
    cancel?(reason: PendingDocumentCommandCancellation): void
    retainOnDependencyFailure?: boolean
    retainOnSourceLens?: boolean
  }>>([])
  const isCommandRunningRef = useRef(false)
  const pendingDocumentActionCountRef = useRef(0)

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
    cancel?: (reason: PendingDocumentCommandCancellation) => void,
    retention: {
      dependencyFailure?: boolean
      sourceLens?: boolean
    } = {}
  ): void {
    commandQueueRef.current.push({
      run: command,
      cancel,
      retainOnDependencyFailure: retention.dependencyFailure,
      retainOnSourceLens: retention.sourceLens
    })
    runNextDocumentCommand()
  }

  function runNextDocumentCommand(): void {
    if (isCommandRunningRef.current) {
      return
    }
    const queuedCommand = commandQueueRef.current.shift()
    if (!queuedCommand) {
      return
    }

    isCommandRunningRef.current = true
    queuedCommand.run(() => {
      isCommandRunningRef.current = false
      window.setTimeout(runNextDocumentCommand, 0)
    })
  }

  function cancelPendingDocumentCommands(
    reason: PendingDocumentCommandCancellation = 'explicit'
  ): void {
    const pendingCommands = commandQueueRef.current
    commandQueueRef.current = []
    for (const command of pendingCommands) {
      if (
        (reason === 'dependency-failed' && command.retainOnDependencyFailure) ||
        (reason === 'source-lens' && command.retainOnSourceLens)
      ) {
        commandQueueRef.current.push(command)
      } else {
        command.cancel?.(reason)
      }
    }
  }

  function cancelDocumentCommandForSourceLens(onSettled?: () => void): boolean {
    if (!hasSourceLens()) return false
    cancelPendingDocumentCommands('source-lens')
    onSettled?.()
    return true
  }

  function hasPendingDocumentAction(): boolean {
    return pendingDocumentActionCountRef.current > 0
  }

  function runAfterPendingDocumentCommands(
    action: () => unknown,
    onSourceLens?: () => unknown
  ): void {
    pendingDocumentActionCountRef.current += 1
    let released = false
    const release = (): void => {
      if (released) return
      released = true
      pendingDocumentActionCountRef.current -= 1
    }
    enqueueDocumentCommand((onSettled) => {
      if (hasSourceLens() && !onSourceLens) {
        cancelPendingDocumentCommands('source-lens')
        release()
        onSettled()
        return
      }
      const settle = (): void => {
        release()
        onSettled()
      }
      try {
        const result = hasSourceLens() ? onSourceLens?.() : action()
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
    }, release, {
      dependencyFailure: Boolean(onSourceLens),
      sourceLens: Boolean(onSourceLens)
    })
  }

  const resolveDocumentDeletion = createDocumentDeletionResolver({
    documentIntelligence,
    editorStateRef,
    sourceCommands,
    hasSourceLens,
    openSourceLensDraft,
    enqueueDocumentCommand,
    cancelPendingDocumentCommands,
    cancelDocumentCommandForSourceLens,
    updateEditorStateSynchronously
  })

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
              cancelPendingDocumentCommands('dependency-failed')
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
          cancelPendingDocumentCommands('dependency-failed')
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

    void documentIntelligence
      .documentTargetForVisualNavigation(request)
      .then((result) => {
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
        const canonicalResult = restoreVisualNavigationResult(
          visualRequest,
          currentState,
          result
        )
        if (!canonicalResult) {
          resolveDocumentSemanticTargetMove(
            currentState,
            direction,
            granularity,
            onSettled
          )
          return
        }
        if (openDocumentPrefixForMove?.(
          canonicalResult.target.range,
          canonicalResult.target
        )) {
          onSettled?.()
          return
        }

        onDocumentTargetResolved?.(canonicalResult.target)
        updateEditorStateSynchronously((currentState) => {
          const nextState = applyDocumentTargetMoveIntent(
            currentState,
            createDocumentTargetMoveIntent({
              candidateRange: previousRange,
              direction,
              target: canonicalResult.target
            })
          ) ?? currentState
          if (nextState !== currentState) {
            visualPositionPreferenceRef.current =
              createDocumentVisualNavigationPreference({
                state: nextState,
                workspace,
                result: canonicalResult
              })
          }
          return nextState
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

    void documentIntelligence
      .documentTargetForVisualNavigation(request)
      .then((result) => {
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
        const canonicalResult = restoreVisualNavigationResult(
          visualRequest,
          currentState,
          result
        )
        if (!canonicalResult) {
          resolveDocumentSemanticSelectionMove(
            currentState,
            direction,
            granularity,
            onSettled
          )
          return
        }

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
                workspace,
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
        updateEditorStateSynchronously((currentState) => {
          if (!canApplyDocumentTargetMoveResolution(currentState, {
            requestKey,
            workspace,
            previousRange
          })) {
            cancelPendingDocumentCommands('dependency-failed')
            return currentState
          }
          return applyResolvedDocumentSelectionMove(currentState, direction, target)
        })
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

    await documentIntelligence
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

        const inlineMarkup = target?.inlineMarkups?.find(
          (markup) => markup.kind === style
        )
        if (
          inlineMarkup &&
          (isSameSourceRange(selectedRange, inlineMarkup.range) ||
            isSameSourceRange(selectedRange, inlineMarkup.contentRange))
        ) {
          sourceCommands.unwrapPair(inlineMarkup.range, inlineMarkup.contentRange)
          return
        }

        if (
          inlineMarkup &&
          selectedRange.start.offset === selectedRange.end.offset &&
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
    resolveDocumentTargetMoveFromState,
    resolveDocumentSelectionMove,
    resolveDocumentDeletion,
    toggleDocumentInlineStyle,
    resolveLabelAttachTrigger
  }
}

function restoreVisualNavigationResult(
  request: DocumentVisualNavigationRequest,
  state: EditorState,
  result: DocumentVisualTarget | null
): DocumentVisualTarget | null {
  if (!result || !request.projection) return result
  const canonicalSource =
    state.workspace.files[request.projection.filePath]?.contents
  if (canonicalSource === undefined) return null
  const target = restoreDocumentInlineMarkupTarget({
    projection: request.projection,
    canonicalSource,
    target: result.target
  })
  return target ? { ...result, target } : null
}
