import type { SourceRange } from '@tylina/document-intelligence'

import { isCollapsedSourceRange } from '../source-range'
import {
  createSourceSelectionForRange,
  type SourceSelection
} from '../source-pane'
import type { EditorState } from '../types'

const DOCUMENT_ANCHOR_PLACEHOLDER = '\u00A0'

export interface EditableDocumentSourceContext {
  filePath: string
  source: string
  selection: SourceSelection
}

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
  return createEditableDocumentSourceContext(state)?.selection ?? null
}

export function createEditableDocumentSourceContext(
  state: EditorState
): EditableDocumentSourceContext | null {
  if (!isDocumentEditingSurfaceActive(state) || state.documentInvisibleSourceTarget) {
    return null
  }

  const filePath = state.selectedSourceRange?.filePath
  const source = filePath ? state.workspace.files[filePath]?.contents : undefined
  if (!filePath || source === undefined) {
    return null
  }

  const selection = createSourceSelectionForRange({
    source,
    mainFilePath: filePath,
    selectedSourceRange: state.selectedSourceRange
  })
  return selection ? { filePath, source, selection } : null
}

export function isDocumentEditingSurfaceActive(state: EditorState): boolean {
  return (
    (state.mode === 'document' || state.mode === 'split') &&
    state.activeEditingSurface === 'document'
  )
}

export function canAcceptDocumentInput({
  state,
  hasDocumentIntelligence,
  hasCanonicalSelection,
  hasPendingDocumentCommand = false
}: {
  state: EditorState
  hasDocumentIntelligence: boolean
  hasCanonicalSelection: boolean
  hasPendingDocumentCommand?: boolean
}): boolean {
  return Boolean(
    isDocumentEditingSurfaceActive(state) &&
    !state.documentNodeDragPreview &&
    hasDocumentIntelligence &&
    (hasCanonicalSelection || state.documentComposition || hasPendingDocumentCommand) &&
    state.preview.kind === 'typst'
  )
}

export function createDocumentTargetAnchorCaretPositions(
  state: EditorState
): EditorState['selectedRenderedPositions'] {
  const target = state.documentInvisibleSourceTarget ?? state.documentProviderCoarseTarget
  if (!target) return []

  return target.anchorBoxes.map((box) => ({
    pageIndex: box.pageIndex,
    x: box.x,
    y: box.y,
    height: box.height,
    kind: 'text'
  }))
}

export function shouldRetainDocumentInputBridgePlacement(state: EditorState): boolean {
  if (
    state.sourceLensPreview ||
    state.preamblePreview ||
    state.documentNodeDragPreview ||
    !isDocumentEditingSurfaceActive(state)
  ) {
    return false
  }

  if (state.documentComposition || state.documentAnchor) {
    return true
  }

  const sourceTarget =
    state.documentInvisibleSourceTarget ?? state.documentProviderCoarseTarget
  if (sourceTarget?.anchorBoxes.length) {
    return true
  }

  return Boolean(
    state.preview.kind === 'typst' &&
    state.selectedSourceRange &&
    isCollapsedSourceRange(state.selectedSourceRange) &&
    state.selectedRenderedPositions.length === 0
  )
}
