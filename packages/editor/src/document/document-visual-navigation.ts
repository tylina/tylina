import type {
  DocumentVisualTarget,
  SourceRange,
  WorkspaceState
} from '@tylina/document-intelligence'

import type {
  DocumentTargetForVisualNavigationRequest,
  RenderedPosition
} from '@tylina/editor-host/document-intelligence'
import {
  applyDocumentInlineMarkupTargetProjection,
  applyDocumentTargetMoveIntent,
  applySelectedRenderedPositions,
  createDocumentInteractableFilePaths,
  createEditorCompileWorkspace,
  createDocumentTargetMoveContext,
  createDocumentTargetMoveIntent,
  createDocumentTargetMoveWorkspace,
  projectDocumentInlineMarkupCaretOffset,
  projectDocumentInlineMarkupSourceRange,
  readActiveDocumentInlineMarkupSourceProjection,
  restoreDocumentInlineMarkupTarget,
  type DocumentArrowDirection,
  type DocumentInlineMarkupSourceProjection,
  type DocumentMoveGranularity,
  type EditorState
} from '../editor/state'
import { isSameSourceRange } from '../editor/source-range'
import type { DocumentRenderedPositionPreference } from './use-rendered-source-feedback'
import { collapseRenderedCaretOccurrenceAliases } from './rendered-caret-occurrences'

export interface DocumentVisualNavigationRequest {
  workspace: WorkspaceState
  request: DocumentTargetForVisualNavigationRequest
  previousRange: SourceRange
  focusOffset: number
  projection: DocumentInlineMarkupSourceProjection | null
}

export interface ResolvedDocumentVisualNavigation {
  result: DocumentVisualTarget
  workspace: WorkspaceState
}

export function applyResolvedDocumentVisualNavigation({
  state,
  previousRange,
  resolution,
  direction
}: {
  state: EditorState
  previousRange: SourceRange
  resolution: ResolvedDocumentVisualNavigation
  direction: DocumentArrowDirection
}): {
  state: EditorState
  preference: DocumentRenderedPositionPreference
} {
  const { result } = resolution
  const nextState = applyDocumentTargetMoveIntent(
    state,
    createDocumentTargetMoveIntent({
      candidateRange: previousRange,
      direction,
      target: result.target
    })
  ) ?? state
  const preference = createDocumentVisualNavigationPreference({
    state: nextState,
    workspace: resolution.workspace,
    result
  })
  if (result.target.kind !== 'text') return { state: nextState, preference }

  return {
    state: applySelectedRenderedPositions(
      nextState,
      isSameSourceRange(previousRange, result.target.range)
        ? prioritizeVisualNavigationOccurrence(
            result.position,
            state.selectedRenderedPositions
          )
        : [result.position]
    ),
    preference
  }
}

export async function resolveDocumentVisualNavigationResult({
  state,
  visualRequest,
  query,
  queryPositions
}: {
  state: EditorState
  visualRequest: DocumentVisualNavigationRequest
  query(
    request: DocumentTargetForVisualNavigationRequest
  ): Promise<DocumentVisualTarget | null>
  queryPositions?(request: {
    workspace: WorkspaceState
    filePath: string
    offset: number
  }): Promise<RenderedPosition[]>
}): Promise<ResolvedDocumentVisualNavigation | null> {
  const initialResult = restoreDocumentVisualNavigationResult(
    visualRequest,
    state,
    await query(visualRequest.request)
  )
  if (!initialResult) return null

  const resolved = {
    result: initialResult,
    workspace: visualRequest.workspace,
    projection: visualRequest.projection
  }

  return queryPositions
    ? rebaseVisualNavigationForProjectionTransition({
        state,
        visualRequest,
        resolved,
        queryPositions
      })
    : { result: resolved.result, workspace: resolved.workspace }
}

async function rebaseVisualNavigationForProjectionTransition({
  state,
  visualRequest,
  resolved,
  queryPositions
}: {
  state: EditorState
  visualRequest: DocumentVisualNavigationRequest
  resolved: {
    result: DocumentVisualTarget
    workspace: WorkspaceState
    projection: DocumentInlineMarkupSourceProjection | null
  }
  queryPositions(request: {
    workspace: WorkspaceState
    filePath: string
    offset: number
  }): Promise<RenderedPosition[]>
}): Promise<ResolvedDocumentVisualNavigation> {
  const nextProjectionState = applyDocumentInlineMarkupTargetProjection(
    state,
    resolved.result.target
  )
  const nextProjection = readActiveDocumentInlineMarkupSourceProjection(
    nextProjectionState
  )
  if (isSameInlineMarkupProjection(resolved.projection, nextProjection)) {
    return { result: resolved.result, workspace: resolved.workspace }
  }

  const filePath = resolved.result.target.range.filePath
  if (filePath !== visualRequest.previousRange.filePath) {
    return { result: resolved.result, workspace: resolved.workspace }
  }
  const nextWorkspace = createEditorCompileWorkspace(nextProjectionState)
  const originOffset = nextProjection
    ? projectDocumentInlineMarkupCaretOffset(nextProjection, visualRequest.focusOffset)
    : visualRequest.focusOffset
  const destinationOffset = nextProjection
    ? projectDocumentInlineMarkupCaretOffset(
        nextProjection,
        resolved.result.target.range.start.offset
      )
    : resolved.result.target.range.start.offset
  const [originPositions, destinationPositions] = await Promise.all([
    queryPositions({ workspace: nextWorkspace, filePath, offset: originOffset }),
    queryPositions({ workspace: nextWorkspace, filePath, offset: destinationOffset })
  ])
  const originPosition = closestRenderedTextPosition(
    originPositions,
    state.selectedRenderedPositions[0] ?? resolved.result.position
  )
  const destinationPosition = closestRenderedTextPosition(
    destinationPositions,
    resolved.result.position
  )
  if (!originPosition || !destinationPosition) {
    return { result: resolved.result, workspace: resolved.workspace }
  }

  return {
    workspace: nextWorkspace,
    result: {
      ...resolved.result,
      position: destinationPosition,
      preferredX: originPosition.x
    }
  }
}

function isSameInlineMarkupProjection(
  left: DocumentInlineMarkupSourceProjection | null,
  right: DocumentInlineMarkupSourceProjection | null
): boolean {
  return left === right || Boolean(
    left &&
    right &&
    left.filePath === right.filePath &&
    left.sourceRevision === right.sourceRevision &&
    left.projectedSource === right.projectedSource
  )
}

function closestRenderedTextPosition(
  positions: RenderedPosition[],
  reference: RenderedPosition
): RenderedPosition | null {
  return positions
    .filter((position) => position.kind === 'text')
    .sort((left, right) =>
      renderedPositionDistance(left, reference) -
      renderedPositionDistance(right, reference)
    )[0] ?? null
}

function renderedPositionDistance(
  position: RenderedPosition,
  reference: RenderedPosition
): number {
  const pageDistance = position.pageIndex - reference.pageIndex
  const verticalDistance = position.y - reference.y
  const horizontalDistance = position.x - reference.x
  return pageDistance * pageDistance * 1_000_000_000 +
    verticalDistance * verticalDistance * 1_000 +
    horizontalDistance * horizontalDistance
}

export function createDocumentVisualNavigationRequest(
  state: EditorState,
  direction: DocumentArrowDirection,
  preference: DocumentRenderedPositionPreference | null,
  granularity: DocumentMoveGranularity = 'character',
  extendSelection = false
): DocumentVisualNavigationRequest | null {
  const selectedRange = state.selectedSourceRange
  const pageCountRecovery = state.documentAnchorPageCountRecovery
  const visualGranularity = createProviderVisualGranularity(
    direction,
    granularity
  )
  if (
    !visualGranularity ||
    !selectedRange ||
    (
      !extendSelection &&
      selectedRange.start.offset !== selectedRange.end.offset
    ) ||
    (
      pageCountRecovery &&
      (pageCountRecovery.direction === undefined ||
        pageCountRecovery.direction === direction) &&
      pageCountRecovery.stableRange.filePath === selectedRange.filePath &&
      pageCountRecovery.stableRange.start.offset === selectedRange.start.offset &&
      pageCountRecovery.stableRange.end.offset === selectedRange.end.offset
    ) ||
    state.activeEditingSurface !== 'document' ||
    state.documentAnchor ||
    state.documentInvisibleSourceTarget ||
    state.documentProviderCoarseTarget ||
    state.documentStructureSelectionReturnTarget
  ) {
    return null
  }

  const focusOffset = extendSelection
    ? state.documentSelectionFocusOffset ??
      (
        direction === 'left' || direction === 'up'
          ? selectedRange.start.offset
          : selectedRange.end.offset
      )
    : selectedRange.start.offset
  const projection = readActiveDocumentInlineMarkupSourceProjection(state)
  const providerFocusOffset = projection
    ? projectCaretOffset(projection, selectedRange, focusOffset)
    : focusOffset
  const providerSelectedRange = projection
    ? projectDocumentInlineMarkupSourceRange({
        projection,
        range: selectedRange
      })
    : selectedRange
  if (providerFocusOffset === null || !providerSelectedRange) {
    return null
  }
  const currentPreference = doesPreferenceTrackOffset(
    preference,
    state,
    selectedRange.filePath,
    focusOffset
  )
    ? preference
    : null
  const workspace = projection
    ? createEditorCompileWorkspace(state)
    : createDocumentTargetMoveWorkspace(state)
  const hasExactRenderedPreview =
    state.preview.kind === 'typst' &&
    state.preview.snapshot.sourceRevision === workspace.sourceRevision &&
    state.preview.snapshot.renderGeneration === state.workspace.renderGeneration
  const renderedOrigin =
    currentPreference?.verticalNavigation?.origin ??
    (
      hasExactRenderedPreview &&
      selectedRange.start.offset === selectedRange.end.offset
        ? originForRenderedPosition(state.selectedRenderedPositions[0])
        : undefined
    )
  const preferredX =
    currentPreference?.verticalNavigation?.preferredX ??
    currentPreference?.pagePoint.x ??
    renderedOrigin?.x

  const canonicalContext = extendSelection
    ? {
        selectedStartOffset: selectedRange.start.offset,
        selectedEndOffset: selectedRange.end.offset,
        originStartOffset: focusOffset,
        originEndOffset: focusOffset,
        direction,
        intent: 'select' as const
      }
    : createDocumentTargetMoveContext(state, direction)
  return {
    workspace,
    previousRange: selectedRange,
    focusOffset,
    projection,
    request: {
      workspace,
      filePath: selectedRange.filePath,
      offset: providerFocusOffset,
      direction,
      granularity: visualGranularity,
      ...(renderedOrigin ? { origin: renderedOrigin } : {}),
      ...(preferredX !== undefined && Number.isFinite(preferredX)
        ? { preferredX }
        : {}),
      allowedFilePaths: createDocumentInteractableFilePaths(state),
      context: projection && canonicalContext
        ? {
            ...canonicalContext,
            selectedStartOffset: providerSelectedRange.start.offset,
            selectedEndOffset: providerSelectedRange.end.offset,
            originStartOffset: canonicalContext.originStartOffset === null ||
                canonicalContext.originStartOffset === undefined
              ? canonicalContext.originStartOffset
              : projectCaretOffset(
                  projection,
                  selectedRange,
                  canonicalContext.originStartOffset
                ),
            originEndOffset: canonicalContext.originEndOffset === null ||
                canonicalContext.originEndOffset === undefined
              ? canonicalContext.originEndOffset
              : projectCaretOffset(
                  projection,
                  selectedRange,
                  canonicalContext.originEndOffset
                )
          }
        : canonicalContext
    }
  }
}

function restoreDocumentVisualNavigationResult(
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

export function createDocumentVisualNavigationPreference({
  state,
  workspace,
  result
}: {
  state: EditorState
  workspace: WorkspaceState
  result: DocumentVisualTarget
}): DocumentRenderedPositionPreference {
  const position = result.position
  return {
    workspaceRootPath: state.workspace.rootPath,
    filePath: result.target.range.filePath,
    offset: result.target.range.start.offset,
    pageIndex: position.pageIndex,
    pagePoint: {
      x: position.x,
      y: position.y - position.height / 2
    },
    renderGeneration: workspace.renderGeneration,
    sourceRevision: workspace.sourceRevision,
    verticalNavigation: {
      origin: originForRenderedPosition(position)!,
      preferredX: result.preferredX
    }
  }
}

function doesPreferenceTrackOffset(
  preference: DocumentRenderedPositionPreference | null,
  state: EditorState,
  filePath: string,
  offset: number
): preference is DocumentRenderedPositionPreference {
  return Boolean(
    preference &&
    preference.workspaceRootPath === state.workspace.rootPath &&
    preference.filePath === filePath &&
    preference.offset === offset &&
    preference.renderGeneration === state.workspace.renderGeneration &&
    preference.sourceRevision === createEditorCompileWorkspace(state).sourceRevision
  )
}

function projectCaretOffset(
  projection: DocumentInlineMarkupSourceProjection,
  selectedRange: SourceRange,
  offset: number
): number | null {
  return projectDocumentInlineMarkupSourceRange({
    projection,
    range: {
      filePath: selectedRange.filePath,
      start: { ...selectedRange.start, offset },
      end: { ...selectedRange.end, offset }
    }
  })?.start.offset ?? null
}

function createProviderVisualGranularity(
  direction: DocumentArrowDirection,
  granularity: DocumentMoveGranularity
): DocumentTargetForVisualNavigationRequest['granularity'] | null {
  if (
    granularity === 'character' &&
    (direction === 'up' || direction === 'down')
  ) {
    return 'character'
  }
  if (
    granularity === 'visualLine' &&
    (direction === 'left' || direction === 'right')
  ) {
    return 'visualLine'
  }
  if (
    granularity === 'document' &&
    (direction === 'up' || direction === 'down')
  ) {
    return 'document'
  }
  return null
}

function originForRenderedPosition(
  position: RenderedPosition | undefined
): Omit<RenderedPosition, 'kind'> | undefined {
  if (!position) return undefined
  return {
    pageIndex: position.pageIndex,
    x: position.x,
    y: position.y,
    height: position.height
  }
}

function prioritizeVisualNavigationOccurrence(
  position: RenderedPosition,
  currentPositions: RenderedPosition[]
): RenderedPosition[] {
  const positions = [
    position,
    ...currentPositions.filter(
      (candidate) => !isSameRenderedPosition(candidate, position)
    )
  ]
  return collapseRenderedCaretOccurrenceAliases(positions, true)
}

function isSameRenderedPosition(
  left: RenderedPosition,
  right: RenderedPosition
): boolean {
  return left.pageIndex === right.pageIndex &&
    left.x === right.x &&
    left.y === right.y &&
    left.height === right.height &&
    left.kind === right.kind &&
    left.occurrenceId === right.occurrenceId &&
    left.caretAffinity === right.caretAffinity
}
