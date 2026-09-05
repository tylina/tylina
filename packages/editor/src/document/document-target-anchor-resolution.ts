import type {
  DocumentTarget,
  SourceRange,
  WorkspaceState
} from '@tylina/document-intelligence'

import type {
  RenderedSelectionBox,
  TylinaApi
} from '@tylina/editor-host/document-intelligence'
import type { EditorState } from '../editor/state'
import { isCollapsedSourceRange, isSameSourceRange } from '../editor/source-range'

type DocumentTargetAnchorProvider = Pick<
  TylinaApi['documentIntelligence'],
  'renderedPositionsForSourceOffset' | 'renderedSelectionBoxesForSourceRange'
>

export async function resolveDocumentTargetAnchorBoxes({
  provider,
  workspace,
  state,
  target,
  returnRange,
  presentedFeedback
}: {
  provider: DocumentTargetAnchorProvider
  workspace: WorkspaceState
  state: EditorState
  target: DocumentTarget | null
  returnRange: SourceRange | null
  presentedFeedback?: {
    positions: EditorState['selectedRenderedPositions']
    selectionBoxes: EditorState['selectedRenderedSelectionBoxes']
  }
}): Promise<RenderedSelectionBox[] | undefined> {
  if (
    !target ||
    (target.kind !== 'invisibleSource' && target.kind !== 'providerCoarse')
  ) {
    return undefined
  }

  const retained = readCurrentDocumentTargetAnchorBoxes(state, returnRange)
  if (retained.length > 0 || !returnRange) return retained
  const presented = documentTargetAnchorBoxesForPresentedFeedback(presentedFeedback)
  if (presented.length > 0) return presented
  const anchorFallback = readDocumentAnchorFallbackBoxes(state)
  if (anchorFallback.length > 0) return anchorFallback

  if (!isCollapsedSourceRange(returnRange)) {
    return provider.renderedSelectionBoxesForSourceRange({
      workspace,
      filePath: returnRange.filePath,
      startOffset: returnRange.start.offset,
      endOffset: returnRange.end.offset
    }).catch(() => [])
  }

  const positions = await provider.renderedPositionsForSourceOffset({
    workspace,
    filePath: returnRange.filePath,
    offset: returnRange.start.offset
  }).catch(() => [])
  return positions.map((position) => ({
    pageIndex: position.pageIndex,
    x: position.x,
    y: position.y,
    width: 2,
    height: position.height
  }))
}

function documentTargetAnchorBoxesForPresentedFeedback(
  feedback: {
    positions: EditorState['selectedRenderedPositions']
    selectionBoxes: EditorState['selectedRenderedSelectionBoxes']
  } | undefined
): RenderedSelectionBox[] {
  if (feedback?.selectionBoxes.length) {
    return feedback.selectionBoxes.map((box) => ({ ...box }))
  }
  return feedback?.positions.map((position) => ({
    pageIndex: position.pageIndex,
    x: position.x,
    y: position.y,
    width: 2,
    height: position.height
  })) ?? []
}

function readDocumentAnchorFallbackBoxes(
  state: EditorState
): RenderedSelectionBox[] {
  const feedback = state.documentAnchor?.pageCountMismatchFallbackFeedback
  const sourceTarget =
    feedback?.documentInvisibleSourceTarget ??
    feedback?.documentProviderCoarseTarget
  if (sourceTarget?.anchorBoxes.length) {
    return sourceTarget.anchorBoxes.map((box) => ({ ...box }))
  }
  if (feedback?.selectedRenderedSelectionBoxes.length) {
    return feedback.selectedRenderedSelectionBoxes.map((box) => ({ ...box }))
  }
  return feedback?.selectedRenderedPositions.map((position) => ({
    pageIndex: position.pageIndex,
    x: position.x,
    y: position.y,
    width: 2,
    height: position.height
  })) ?? []
}

function readCurrentDocumentTargetAnchorBoxes(
  state: EditorState,
  returnRange: SourceRange | null
): RenderedSelectionBox[] {
  if (!returnRange || !isSameSourceRange(state.selectedSourceRange, returnRange)) {
    return []
  }

  const sourceTarget =
    state.documentInvisibleSourceTarget ?? state.documentProviderCoarseTarget
  if (sourceTarget?.anchorBoxes.length) {
    return sourceTarget.anchorBoxes.map((box) => ({ ...box }))
  }
  if (state.selectedRenderedSelectionBoxes.length > 0) {
    return state.selectedRenderedSelectionBoxes.map((box) => ({ ...box }))
  }
  return state.selectedRenderedPositions.map((position) => ({
    pageIndex: position.pageIndex,
    x: position.x,
    y: position.y,
    width: 2,
    height: position.height
  }))
}
