import type { SourceRange } from '@tylina/document-intelligence'

import { isCollapsedSourceRange } from '../source-range'
import {
  createSourceSelectionForRange,
  type SourceSelection
} from '../source-pane'
import type { EditorState } from '../types'
import { readWorkspaceMainSource } from '../workspace-source'

const DOCUMENT_ANCHOR_PLACEHOLDER = '\u00A0'

export function createDocumentPlaceholderAnchorPreviewSource(
  source: string,
  selectedSourceRange: SourceRange
): string | null {
  if (!isCollapsedSourceRange(selectedSourceRange)) {
    return null
  }
  const offset = selectedSourceRange.start.offset
  if (!Number.isInteger(offset) || offset < 0 || offset > source.length) {
    return null
  }
  return source.slice(0, offset) + DOCUMENT_ANCHOR_PLACEHOLDER + source.slice(offset)
}

export function createEditableDocumentSelection(state: EditorState): SourceSelection | null {
  if (!isDocumentEditingSurfaceActive(state) || state.documentInvisibleSourceTarget) {
    return null
  }

  return createSourceSelectionForRange({
    source: readWorkspaceMainSource(state.workspace),
    mainFilePath: state.workspace.mainFilePath,
    selectedSourceRange: state.selectedSourceRange
  })
}

export function isDocumentEditingSurfaceActive(state: EditorState): boolean {
  return (
    state.mode === 'document' ||
    (state.mode === 'split' && state.activeEditingSurface === 'document')
  )
}
