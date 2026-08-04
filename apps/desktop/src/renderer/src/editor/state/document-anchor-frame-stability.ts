import type {
  DocumentTarget,
  SourceRange
} from '@tylina/document-intelligence'

import {
  cloneSourceRange,
  isCollapsedSourceRange,
  isSameSourceRange
} from '../source-range'
import { hasTransientPreview } from '../transient-previews'
import type { EditorState } from '../types'
import {
  createEditorCompileRequestKey,
  createEditorCompileWorkspace
} from './compile'
import { isDocumentEditingSurfaceActive } from './document-editing'
import { applyDocumentPlaceholderAnchorRange } from './document-targets'
import {
  cloneDocumentAnchorFallbackFeedback
} from './document-anchor-recovery'

export interface DocumentAnchorFrameInput {
  requestKey: string
  sourceRevision: number
  selectedSourceRange: SourceRange
}

export type DocumentAnchorFramePresentationDecision =
  | { kind: 'present'; state: EditorState }
  | { kind: 'replace-with-anchor'; state: EditorState }

export function guardDocumentAnchorPageCount(
  state: EditorState,
  expectedPageCount: number,
  {
    pageCountMismatchFallbackRange
  }: {
    pageCountMismatchFallbackRange?: SourceRange | null
  } = {}
): EditorState {
  if (!state.documentAnchor || expectedPageCount < 0) return state
  return {
    ...state,
    documentAnchor: {
      ...state.documentAnchor,
      expectedPageCount,
      ...(pageCountMismatchFallbackRange === undefined
        ? {}
        : {
            pageCountMismatchFallbackRange: pageCountMismatchFallbackRange
              ? cloneSourceRange(pageCountMismatchFallbackRange)
              : null,
            pageCountMismatchFallbackFeedback:
              isSameSourceRange(
                state.documentAnchor.pageCountMismatchFallbackRange ?? null,
                pageCountMismatchFallbackRange ?? null
              )
                ? cloneDocumentAnchorFallbackFeedback(
                    state.documentAnchor.pageCountMismatchFallbackFeedback
                  )
                : null
          })
    }
  }
}

export function rejectDocumentAnchorPageCountChange(
  state: EditorState,
  renderedPageCount: number
): EditorState | null {
  const anchor = state.documentAnchor
  if (
    !anchor ||
    anchor.expectedPageCount === undefined ||
    anchor.expectedPageCount === renderedPageCount
  ) {
    return null
  }
  const fallbackRange = anchor.pageCountMismatchFallbackRange ?? null
  const fallbackFeedback = cloneDocumentAnchorFallbackFeedback(
    anchor.pageCountMismatchFallbackFeedback
  )
  const direction = anchor.pageCountMismatchDirection
  return {
    ...state,
    documentAnchor: null,
    documentAnchorPageCountRecovery: fallbackRange
      ? {
          ...(direction ? { direction } : {}),
          skippedRange: cloneSourceRange(anchor.selectedSourceRange),
          stableRange: cloneSourceRange(fallbackRange)
        }
      : null,
    selectedSourceRange: fallbackRange
      ? cloneSourceRange(fallbackRange)
      : null,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget:
      fallbackFeedback?.documentInvisibleSourceTarget ?? null,
    documentProviderCoarseTarget:
      fallbackFeedback?.documentProviderCoarseTarget ?? null,
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions:
      fallbackFeedback?.selectedRenderedPositions ?? [],
    selectedRenderedSelectionBoxes:
      fallbackFeedback?.selectedRenderedSelectionBoxes ?? [],
    compileError: null
  }
}

export function createDocumentAnchorFrameProbe(
  state: EditorState,
  identity: Pick<DocumentAnchorFrameInput, 'requestKey' | 'sourceRevision'>
): DocumentAnchorFrameInput | null {
  const selectedSourceRange = state.selectedSourceRange
  if (
    !isDocumentEditingSurfaceActive(state) ||
    hasTransientPreview(state) ||
    !selectedSourceRange ||
    !isCollapsedSourceRange(selectedSourceRange)
  ) {
    return null
  }

  return {
    ...identity,
    selectedSourceRange: cloneSourceRange(selectedSourceRange)
  }
}

export function resolveDocumentAnchorFramePresentation(
  state: EditorState,
  input: DocumentAnchorFrameInput,
  target: DocumentTarget | null
): DocumentAnchorFramePresentationDecision {
  if (target || !canResolveDocumentAnchorFramePresentation(state, input)) {
    return { kind: 'present', state }
  }

  const anchored = applyDocumentPlaceholderAnchorRange(
    state,
    input.selectedSourceRange
  )
  return anchored.documentAnchor
    ? { kind: 'replace-with-anchor', state: anchored }
    : { kind: 'present', state }
}

export function canResolveDocumentAnchorFramePresentation(
  state: EditorState,
  input: DocumentAnchorFrameInput
): boolean {
  return (
    isDocumentEditingSurfaceActive(state) &&
    !hasTransientPreview(state) &&
    isCollapsedSourceRange(input.selectedSourceRange) &&
    isSameSourceRange(state.selectedSourceRange, input.selectedSourceRange) &&
    createEditorCompileRequestKey(state) === input.requestKey &&
    createEditorCompileWorkspace(state).sourceRevision === input.sourceRevision
  )
}
