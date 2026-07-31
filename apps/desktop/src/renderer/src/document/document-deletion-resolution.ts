import type { MutableRefObject } from 'react'
import type {
  DocumentTarget,
  SourceCommandPlan,
  SourceEditPlan,
  SourceRange
} from '@tylina/document-intelligence'

import type { TylinaApi } from '../../../shared/document-intelligence'
import {
  applyDocumentDeletionBoundaryAnchor,
  applyDocumentDeletionTargetResolution,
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
import type { DocumentSourceCommands } from '../editor/source-repository/document-source-commands'
import {
  createDocumentSourceEditCandidate
} from '../editor/source-repository/document-source-candidate'
import {
  createDocumentSourceDeletionEdit,
  type DocumentSourceDeletionEdit
} from '../editor/source-repository/document-source-deletion'
import type { SourceLensDraft } from '../source-lens/model'
import {
  createDocumentDeletionFailureLensDraft
} from './document-deletion-safety'
import {
  measureDocumentInteractionPromise
} from './document-interaction-performance'

type DocumentDeletionResolutionProvider = Pick<
  TylinaApi['documentIntelligence'],
  'documentTargetForSourceOffset' | 'prepareSourceEdit' | 'validateWorkspace'
>

type DocumentDeletionCandidateEdit = DocumentSourceDeletionEdit & {
  replacement?: string
}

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
  cancelPendingDocumentCommands(reason?: 'dependency-failed' | 'source-lens'): void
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
      .then(async (target) => {
        if (cancelDocumentCommandForSourceLens()) return
        const currentState = editorStateRef.current
        if (!canApplyDocumentEditTargetResolution(currentState, {
          requestKey,
          workspace,
          previousRange
        })) {
          cancelPendingDocumentCommands('dependency-failed')
          return
        }
        const inlineMarkerRange = inlineMarkupMarkerRangeForDeletion({
          target,
          filePath: previousRange.filePath,
          edit: deletionEdit
        })
        if (inlineMarkerRange) {
          const source =
            currentState.workspace.files[inlineMarkerRange.filePath]?.contents
          const expectedSelection = source
            ? createSourceSelectionForRange({
                source,
                mainFilePath: inlineMarkerRange.filePath,
                selectedSourceRange: previousRange
              })
            : null
          if (!source || !expectedSelection) {
            cancelPendingDocumentCommands('dependency-failed')
            return
          }
          const plan = await measureDocumentInteractionPromise(
            window.__tylinaDocumentInteractionPerformanceObserver,
            'deletion-edit-plan-query',
            () => documentIntelligence.prepareSourceEdit({
              workspace,
              filePath: inlineMarkerRange.filePath,
              startOffset: inlineMarkerRange.start.offset,
              endOffset: inlineMarkerRange.end.offset,
              replacement: ''
            })
          )
          if (
            cancelDocumentCommandForSourceLens() ||
            !canApplyDocumentEditTargetResolution(editorStateRef.current, {
              requestKey,
              workspace,
              previousRange
            })
          ) {
            cancelPendingDocumentCommands('dependency-failed')
            return
          }
          const commandPlan = createSourceCommandPlanForPreparedDeletion({
            source,
            requestedRange: inlineMarkerRange,
            plan
          })
          if (!commandPlan) {
            cancelPendingDocumentCommands('dependency-failed')
            return
          }
          const [plannedEdit] = commandPlan.edits
          if (!plannedEdit || commandPlan.edits.length !== 1) {
            cancelPendingDocumentCommands('dependency-failed')
            return
          }
          await validateAndApplyDocumentDeletion({
            sourceState: currentState,
            edit: {
              start: plannedEdit.startOffset,
              end: plannedEdit.endOffset,
              replacement: plannedEdit.replacement
            },
            apply: () => sourceCommands.applySourceCommandPlan({
              expectedSource: source,
              expectedSelection,
              plan: commandPlan
            })
          })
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
          if (atomicTextEdit) {
            await validateAndApplyDocumentDeletion({
              sourceState: currentState,
              edit: atomicTextEdit,
              apply: () => sourceCommands.deleteRange(target.range)
            })
          }
          return
        }
        if (!target || target.kind === 'text') {
          return validateAndApplyDocumentDeletion({
            sourceState: currentState,
            edit: deletionEdit,
            apply: () => sourceCommands.delete(direction, granularity)
          })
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

  async function validateAndApplyDocumentDeletion({
    sourceState,
    edit,
    apply
  }: {
    sourceState: EditorState
    edit: DocumentDeletionCandidateEdit
    apply(): unknown
  }): Promise<void> {
    const selectedRange = sourceState.selectedSourceRange
    if (!documentIntelligence || !selectedRange) return
    const workspace = createDocumentTargetMoveWorkspace(sourceState)
    const expectedSource = workspace.files[selectedRange.filePath]?.contents
    if (expectedSource === undefined) {
      cancelPendingDocumentCommands('dependency-failed')
      return
    }
    const candidate = createDocumentSourceEditCandidate({
      workspace,
      filePath: selectedRange.filePath,
      expectedSource,
      startOffset: edit.start,
      endOffset: edit.end,
      replacement: edit.replacement ?? ''
    })
    if (!candidate) {
      cancelPendingDocumentCommands('dependency-failed')
      return
    }
    const requestKey = createEditorCompileRequestKey(sourceState)
    const validation = await measureDocumentInteractionPromise(
      window.__tylinaDocumentInteractionPerformanceObserver,
      'deletion-safety-query',
      () => documentIntelligence.validateWorkspace({
        workspace: candidate.workspace
      })
    ).catch((error) => {
      reportDocumentDeletionProviderError({
        error,
        requestKey,
        workspace,
        previousRange: selectedRange
      })
      return null
    })
    if (!validation || cancelDocumentCommandForSourceLens()) return
    if (!canApplyDocumentEditTargetResolution(editorStateRef.current, {
      requestKey,
      workspace,
      previousRange: selectedRange
    })) {
      cancelPendingDocumentCommands('dependency-failed')
      return
    }
    if (validation.valid) {
      apply()
      return
    }

    const draft = createDocumentDeletionFailureLensDraft({
      state: sourceState,
      edit
    })
    if (!draft) {
      cancelPendingDocumentCommands('dependency-failed')
      return
    }
    cancelPendingDocumentCommands('source-lens')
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
    cancelPendingDocumentCommands('dependency-failed')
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

function inlineMarkupMarkerRangeForDeletion({
  target,
  filePath,
  edit
}: {
  target: DocumentTarget | null
  filePath: string
  edit: DocumentSourceDeletionEdit
}): SourceRange | null {
  if (target?.kind !== 'text') return null
  for (const markup of target.inlineMarkups ?? []) {
    for (const markerRange of [
      markup.openingMarkerRange,
      markup.closingMarkerRange
    ]) {
      if (
        markerRange.filePath === filePath &&
        markerRange.start.offset === edit.start &&
        markerRange.end.offset === edit.end
      ) {
        return markerRange
      }
    }
  }
  return null
}

function createSourceCommandPlanForPreparedDeletion({
  source,
  requestedRange,
  plan
}: {
  source: string
  requestedRange: SourceRange
  plan: SourceEditPlan
}): SourceCommandPlan | null {
  const startOffset = plan.replaceStartOffset ?? requestedRange.start.offset
  const endOffset = plan.replaceEndOffset ?? requestedRange.end.offset
  const selectionOffset = plan.selectionOffset ?? plan.replacement.length
  if (
    !Number.isInteger(startOffset) ||
    !Number.isInteger(endOffset) ||
    !Number.isInteger(selectionOffset) ||
    startOffset < 0 ||
    endOffset < startOffset ||
    endOffset > source.length ||
    selectionOffset < 0 ||
    selectionOffset > plan.replacement.length
  ) {
    return null
  }

  const selection = startOffset + selectionOffset
  return {
    edits: [{
      startOffset,
      endOffset,
      replacement: plan.replacement
    }],
    selectionStartOffset: selection,
    selectionEndOffset: selection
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
