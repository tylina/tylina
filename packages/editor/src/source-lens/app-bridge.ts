import type { SourceRange } from '@tylina/document-intelligence'
import {
  applySelectedRenderedSelectionBoxes,
  applySelectedSourceRange,
  cancelSourceLensPreviewDraft,
  type EditorState
} from '../editor/state'
import { createCollapsedSourceRange } from '../editor/source-text'
import { readWorkspaceMainSource } from '../editor/workspace-source'
import { createSourceEditorDocument } from '../source-editor/model'
import {
  createCodeTriggerSourceLensDraft,
  createInlineMathTriggerSourceLensDraft,
  createReferenceTriggerSourceLensDraft,
  shouldUseDocumentTargetSourceLensExitMove,
  type SourceLensDraft
} from './model'
import {
  createSourceLensLanguageContext,
  type SourceLensLanguageContext
} from './language-context'
import type { PendingSourceLensInput } from './pending-anchored-input'

export function createSourceLensLanguageContextForDraft({
  state,
  draft
}: {
  state: EditorState
  draft: SourceLensDraft | null
}): SourceLensLanguageContext | null {
  if (
    !draft ||
    draft.presentation === 'inline-function-argument' ||
    !state.workspace.files[draft.range.filePath]
  ) {
    return null
  }

  const document = createSourceEditorDocument({
    workspace: state.workspace,
    filePath: draft.range.filePath
  })

  return createSourceLensLanguageContext({
    sessionId: requireSourceLensSessionId(draft),
    document,
    replaceRange: {
      start: draft.range.start.offset,
      end: draft.range.end.offset
    },
    value: draft.value,
    replacementPrefix: draft.replacementPrefix,
    replacementSuffix: `${draft.replacementSuffix ?? ''}${draft.sourceEditPlan?.trailingSeparator ?? ''}` || undefined,
    selection: draft.initialSelection ?? { start: 0, end: 0 },
    version: state.workspace.sourceRevision + 2 + (draft.languageVersion ?? 0)
  })
}

export function requireSourceLensSessionId(draft: SourceLensDraft): number {
  if (draft.sessionId === undefined) {
    throw new Error('Active source lens draft has no session identity')
  }
  return draft.sessionId
}

export function restoreSourceLensAnchorSelection(
  currentState: EditorState,
  draft: SourceLensDraft | null,
  exitDirection?: 'left' | 'right' | 'up' | 'down'
): EditorState {
  const cancelledState = cancelSourceLensPreviewDraft(currentState)
  const source = draft
    ? cancelledState.workspace.files[draft.range.filePath]?.contents
    : undefined
  const exitRange = draft && exitDirection && source !== undefined &&
      shouldUseDocumentTargetSourceLensExitMove(draft.triggerKind)
    ? createCollapsedSourceRange({
        source,
        mainFilePath: draft.range.filePath,
        offset: exitDirection === 'left' || exitDirection === 'up'
          ? draft.range.start.offset
          : draft.range.end.offset
      })
    : null
  const restoreRange = exitRange ?? draft?.ownerRange ?? (
    draft && !draft.triggerKind ? draft.range : null
  )
  if (!draft || !restoreRange) return cancelledState

  const restoredRangeState = applySelectedSourceRange(cancelledState, restoreRange)
  return applySelectedRenderedSelectionBoxes(restoredRangeState, draft.anchorBoxes)
}

export function isSourceLensExitAtSourceEnd(state: EditorState): boolean {
  const range = state.selectedSourceRange
  const source = range ? state.workspace.files[range.filePath]?.contents : undefined
  return Boolean(range && source !== undefined && range.end.offset >= source.length)
}

export function createLanguageVersionedSourceLensDraft(
  draft: SourceLensDraft,
  sessionId: number
): SourceLensDraft {
  return {
    ...draft,
    sessionId,
    languageVersion: 1
  }
}

export type PendingAnchoredSourceLensTriggerKey = '$' | '#' | '@'

export function isPendingAnchoredSourceLensTriggerKey(
  key: string
): key is PendingAnchoredSourceLensTriggerKey {
  return key === '$' || key === '#' || key === '@'
}

export function createSourceLensTriggerDraftForKey(
  state: EditorState,
  key: PendingAnchoredSourceLensTriggerKey,
  options: { range?: SourceRange } = {}
): SourceLensDraft | null {
  switch (key) {
    case '$':
      return createInlineMathTriggerSourceLensDraft(state, options)
    case '#':
      return createCodeTriggerSourceLensDraft(state, options)
    case '@':
      return createReferenceTriggerSourceLensDraft(state, options)
  }
}

export interface PendingAnchoredSourceLensTrigger {
  key: PendingAnchoredSourceLensTriggerKey
  range: SourceRange
  sourceRevision: number
  input: PendingSourceLensInput
  finishRequested: boolean
}

export function isSameSourceRange(
  left: EditorState['selectedSourceRange'],
  right: NonNullable<EditorState['selectedSourceRange']>
): boolean {
  return (
    left?.filePath === right.filePath &&
    left.start.offset === right.start.offset &&
    left.end.offset === right.end.offset
  )
}

export function createEmptyDocumentStartSourceRange(
  state: EditorState
): SourceRange | null {
  if (readWorkspaceMainSource(state.workspace).length > 0) {
    return null
  }

  const path = state.workspace.mainFilePath
  return {
    filePath: path,
    start: { path, offset: 0, line: 0, column: 0 },
    end: { path, offset: 0, line: 0, column: 0 }
  }
}
