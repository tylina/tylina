import type { SourceRange } from '@tylina/document-intelligence'
import { canDocumentInteractWithSourceRange, type EditorState } from '../editor/state'
import type { PreviewPagePoint } from './preview-pane'

export interface DocumentSelectionDoubleClickCandidate {
  selectedSourceRange: SourceRange
  selectionBoxes: EditorState['selectedRenderedSelectionBoxes']
  workspaceRootPath: EditorState['workspace']['rootPath']
  workspaceMainFilePath: EditorState['workspace']['mainFilePath']
  renderGeneration: number
  sourceRevision: number
  nextPointerSequenceId: number
  readyPointerSequenceId: number | null
}

export function advanceDocumentSelectionDoubleClickCandidate({
  candidate,
  state,
  point,
  pointerSequenceId,
  shiftKey
}: {
  candidate: DocumentSelectionDoubleClickCandidate | null
  state: EditorState
  point: PreviewPagePoint
  pointerSequenceId: number
  shiftKey: boolean
}): DocumentSelectionDoubleClickCandidate | null {
  if (shiftKey) {
    return null
  }

  if (
    candidate &&
    candidate.nextPointerSequenceId === pointerSequenceId &&
    isDocumentSelectionDoubleClickCandidateCurrent(candidate, state) &&
    isPreviewPagePointInsideSelectionBoxes(point, candidate.selectionBoxes)
  ) {
    return {
      ...candidate,
      readyPointerSequenceId: pointerSequenceId
    }
  }

  const selectedSourceRange = state.selectedSourceRange
  const selectionBoxes = state.selectedRenderedSelectionBoxes
  if (
    !selectedSourceRange ||
    selectedSourceRange.start.offset === selectedSourceRange.end.offset ||
    selectionBoxes.length === 0 ||
    !isPreviewPagePointInsideSelectionBoxes(point, selectionBoxes)
  ) {
    return null
  }

  return {
    selectedSourceRange: {
      filePath: selectedSourceRange.filePath,
      start: { ...selectedSourceRange.start },
      end: { ...selectedSourceRange.end }
    },
    selectionBoxes: selectionBoxes.map((box) => ({ ...box })),
    workspaceRootPath: state.workspace.rootPath,
    workspaceMainFilePath: state.workspace.mainFilePath,
    renderGeneration: state.workspace.renderGeneration,
    sourceRevision: state.workspace.sourceRevision,
    nextPointerSequenceId: pointerSequenceId + 1,
    readyPointerSequenceId: null
  }
}

export function consumeDocumentSelectionDoubleClickCandidate({
  candidate,
  state,
  point,
  pointerSequenceId
}: {
  candidate: DocumentSelectionDoubleClickCandidate | null
  state: EditorState
  point: PreviewPagePoint
  pointerSequenceId: number
}): DocumentSelectionDoubleClickCandidate | null {
  return (
    candidate &&
    candidate.readyPointerSequenceId === pointerSequenceId &&
    isDocumentSelectionDoubleClickCandidateCurrent(candidate, state) &&
    isPreviewPagePointInsideSelectionBoxes(point, candidate.selectionBoxes)
  )
    ? candidate
    : null
}

export function isDocumentSelectionDoubleClickCandidateCurrent(
  candidate: DocumentSelectionDoubleClickCandidate,
  state: EditorState
): boolean {
  return (
    state.workspace.rootPath === candidate.workspaceRootPath &&
    state.workspace.mainFilePath === candidate.workspaceMainFilePath &&
    state.workspace.renderGeneration === candidate.renderGeneration &&
    state.workspace.sourceRevision === candidate.sourceRevision &&
    canDocumentInteractWithSourceRange(state, candidate.selectedSourceRange)
  )
}

function isPreviewPagePointInsideSelectionBoxes(
  point: PreviewPagePoint,
  boxes: EditorState['selectedRenderedSelectionBoxes']
): boolean {
  return boxes.some((box) => (
    box.pageIndex === point.pageIndex &&
    box.x <= point.pagePoint.x &&
    point.pagePoint.x <= box.x + box.width &&
    box.y - box.height <= point.pagePoint.y &&
    point.pagePoint.y <= box.y
  ))
}
