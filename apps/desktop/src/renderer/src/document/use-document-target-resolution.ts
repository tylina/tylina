import { useRef } from 'react'
import type { Dispatch, MutableRefObject, SetStateAction } from 'react'
import type { DocumentTarget } from '@tylina/document-intelligence'

import type { TylinaApi } from '../../../shared/document-intelligence'
import {
  applyDocumentDeletionTargetResolution,
  applyDocumentDeletionBoundaryAnchor,
  applyDocumentSelectionMove,
  applyDocumentStructureSelectionReturnMove,
  applyResolvedDocumentSelectionMove,
  applyDocumentTargetMoveIntent,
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
  | 'documentTargetForSourceOffset'
  | 'labelAttachTargetForSourceOffset'
  | 'prepareSourceEdit'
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
  openSourceLensDraft,
  openDocumentPrefixForBoundaryMove,
  openDocumentPrefixForMove
}: {
  documentIntelligence: DocumentTargetResolutionProvider | undefined
  editorStateRef: MutableRefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  sourceCommands: DocumentSourceCommands
  openSourceLensDraft(triggerDraft: SourceLensDraft): void
  openDocumentPrefixForBoundaryMove?: (
    candidateRange: NonNullable<EditorState['selectedSourceRange']>,
    direction: DocumentArrowDirection
  ) => boolean
  openDocumentPrefixForMove?: (
    candidateRange: NonNullable<EditorState['selectedSourceRange']>,
    target: DocumentTarget | null
  ) => boolean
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
            if (!canApplyDocumentEditTargetResolution(editorStateRef.current, {
              requestKey,
              workspace,
              previousRange: openEndedRange
            })) {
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
            resolveDocumentTargetMoveAfterPlanning(
              editorStateRef.current,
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
        const currentState = editorStateRef.current
        if (!canApplyDocumentTargetMoveResolution(currentState, {
          requestKey,
          workspace,
          previousRange
        })) {
          return
        }
        if (openDocumentPrefixForMove?.(candidateRange, target)) {
          return
        }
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
        updateEditorStateSynchronously((currentState) => {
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
    if (!documentIntelligence) {
      sourceCommands.delete(direction, granularity)
      onSettled()
      return
    }

    const sourceState = editorStateRef.current
    const probeRange = createDocumentDeletionTargetProbeRange(sourceState, direction)
    const context = createDocumentDeletionTargetContext(sourceState, direction)
    if (!probeRange || !context || !sourceState.selectedSourceRange) {
      const boundaryState = applyDocumentDeletionBoundaryAnchor(sourceState, direction)
      if (boundaryState) {
        updateEditorStateSynchronously((currentState) =>
          applyDocumentDeletionBoundaryAnchor(currentState, direction) ?? currentState
        )
        onSettled()
        return
      }
      sourceCommands.delete(direction, granularity)
      onSettled()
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
          sourceCommands.deleteRange(target.range)
          return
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
      .catch(() => undefined)
      .finally(onSettled)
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
