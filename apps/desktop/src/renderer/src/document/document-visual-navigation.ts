import type {
  DocumentVisualTarget,
  SourceRange,
  WorkspaceState
} from '@tylina/document-intelligence'

import type {
  DocumentTargetOnAdjacentVisualLineRequest,
  RenderedPosition
} from '../../../shared/document-intelligence'
import {
  createDocumentInteractableFilePaths,
  createDocumentTargetMoveContext,
  createDocumentTargetMoveWorkspace,
  type DocumentArrowDirection,
  type EditorState
} from '../editor/state'
import type { DocumentRenderedPositionPreference } from './use-rendered-source-feedback'

export interface DocumentVisualNavigationRequest {
  workspace: WorkspaceState
  request: DocumentTargetOnAdjacentVisualLineRequest
  previousRange: SourceRange
}

export function createDocumentVisualNavigationRequest(
  state: EditorState,
  direction: DocumentArrowDirection,
  preference: DocumentRenderedPositionPreference | null
): DocumentVisualNavigationRequest | null {
  const selectedRange = state.selectedSourceRange
  if (
    (direction !== 'up' && direction !== 'down') ||
    !selectedRange ||
    selectedRange.start.offset !== selectedRange.end.offset ||
    state.activeEditingSurface !== 'document' ||
    state.compileStatus !== 'success' ||
    state.preview.kind !== 'typst' ||
    state.documentAnchor ||
    state.documentInvisibleSourceTarget ||
    state.documentProviderCoarseTarget ||
    state.documentStructureSelectionReturnTarget
  ) {
    return null
  }

  const currentPreference = doesPreferenceTrackCaret(
    preference,
    state,
    selectedRange
  )
    ? preference
    : null
  const renderedOrigin =
    currentPreference?.verticalNavigation?.origin ??
    originForRenderedPosition(state.selectedRenderedPositions[0])
  const preferredX =
    currentPreference?.verticalNavigation?.preferredX ??
    currentPreference?.pagePoint.x ??
    renderedOrigin?.x
  if (preferredX === undefined || !Number.isFinite(preferredX)) {
    return null
  }

  const workspace = createDocumentTargetMoveWorkspace(state)
  return {
    workspace,
    previousRange: selectedRange,
    request: {
      workspace,
      filePath: selectedRange.filePath,
      offset: selectedRange.start.offset,
      direction,
      ...(renderedOrigin ? { origin: renderedOrigin } : {}),
      preferredX,
      allowedFilePaths: createDocumentInteractableFilePaths(state),
      context: createDocumentTargetMoveContext(state, direction)
    }
  }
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
      y: position.y + position.height / 2
    },
    renderGeneration: workspace.renderGeneration,
    sourceRevision: workspace.sourceRevision,
    verticalNavigation: {
      origin: originForRenderedPosition(position)!,
      preferredX: result.preferredX
    }
  }
}

function doesPreferenceTrackCaret(
  preference: DocumentRenderedPositionPreference | null,
  state: EditorState,
  range: SourceRange
): preference is DocumentRenderedPositionPreference {
  return Boolean(
    preference &&
    preference.workspaceRootPath === state.workspace.rootPath &&
    preference.filePath === range.filePath &&
    preference.offset === range.start.offset &&
    preference.renderGeneration === state.workspace.renderGeneration &&
    preference.sourceRevision === state.workspace.sourceRevision
  )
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
