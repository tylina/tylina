import type { RenderedSelectionBox } from '../rendered-overlay'
import type { EditorState } from '../types'

export function createDocumentTargetAnchorBoxes(
  state: EditorState,
  resolvedAnchorBoxes?: RenderedSelectionBox[]
): RenderedSelectionBox[] {
  if (resolvedAnchorBoxes) {
    return resolvedAnchorBoxes.map((box) => ({ ...box }))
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
