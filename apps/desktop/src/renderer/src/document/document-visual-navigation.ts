import type {
  DocumentVisualTarget,
  SourceRange,
  WorkspaceState
} from '@tylina/document-intelligence'

import type {
  DocumentTargetForVisualNavigationRequest,
  RenderedPosition
} from '../../../shared/document-intelligence'
import {
  applyDocumentInlineMarkupTargetProjection,
  createDocumentInteractableFilePaths,
  createEditorCompileWorkspace,
  createDocumentTargetMoveContext,
  createDocumentTargetMoveWorkspace,
  projectDocumentInlineMarkupSourceRange,
  readActiveDocumentInlineMarkupSourceProjection,
  restoreDocumentInlineMarkupTarget,
  type DocumentArrowDirection,
  type DocumentInlineMarkupSourceProjection,
  type DocumentMoveGranularity,
  type EditorState
} from '../editor/state'
import type { DocumentRenderedPositionPreference } from './use-rendered-source-feedback'

export interface DocumentVisualNavigationRequest {
  workspace: WorkspaceState
  request: DocumentTargetForVisualNavigationRequest
  previousRange: SourceRange
  projection: DocumentInlineMarkupSourceProjection | null
}

export interface ResolvedDocumentVisualNavigation {
  result: DocumentVisualTarget
  workspace: WorkspaceState
}

export async function resolveDocumentVisualNavigationResult({
  state,
  visualRequest,
  direction,
  preference,
  granularity,
  extendSelection,
  query
}: {
  state: EditorState
  visualRequest: DocumentVisualNavigationRequest
  direction: DocumentArrowDirection
  preference: DocumentRenderedPositionPreference | null
  granularity: DocumentMoveGranularity
  extendSelection: boolean
  query(
    request: DocumentTargetForVisualNavigationRequest
  ): Promise<DocumentVisualTarget | null>
}): Promise<ResolvedDocumentVisualNavigation | null> {
  const result = restoreDocumentVisualNavigationResult(
    visualRequest,
    state,
    await query(visualRequest.request)
  )
  if (!result) return null
  if (visualRequest.projection || !result.target.inlineMarkups?.length) {
    return { result, workspace: visualRequest.workspace }
  }

  const projectedState =
    applyDocumentInlineMarkupTargetProjection(state, result.target)
  const baseProjectedRequest = createDocumentVisualNavigationRequest(
    projectedState,
    direction,
    preference,
    granularity,
    extendSelection
  )
  if (!baseProjectedRequest?.projection) {
    return { result, workspace: visualRequest.workspace }
  }
  const projectedRequest =
    baseProjectedRequest.request.preferredX === undefined &&
    visualRequest.request.preferredX !== undefined
      ? {
          ...baseProjectedRequest,
          request: {
            ...baseProjectedRequest.request,
            preferredX: visualRequest.request.preferredX
          }
        }
      : baseProjectedRequest

  const projectedResult = restoreDocumentVisualNavigationResult(
    projectedRequest,
    state,
    await query(projectedRequest.request)
  )
  return projectedResult
    ? { result: projectedResult, workspace: projectedRequest.workspace }
    : null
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
      pageCountRecovery?.direction === direction &&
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
