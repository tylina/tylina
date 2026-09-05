import {
  createDocumentInlineMarkupBreakPlan,
  type DocumentInlineMarkup,
  type DocumentTarget,
  type SourceCommandPlan
} from '@tylina/document-intelligence'

import {
  readActiveDocumentInlineMarkupSourceProjection,
  type EditorState
} from '../editor/state'
import type { SourceSelection } from '../editor/source-pane'

export interface DocumentInlineMarkupBreakTarget {
  filePath: string
  offset: number
  sourceRevision: number
  inlineMarkups: readonly DocumentInlineMarkup[]
}

export interface DocumentInlineMarkupBreakInput {
  expectedSource: string
  expectedSelection: SourceSelection
  plan: SourceCommandPlan
}

export function captureDocumentInlineMarkupBreakTarget(
  state: EditorState,
  target: DocumentTarget | null
): DocumentInlineMarkupBreakTarget | null {
  if (
    target?.kind !== 'text' ||
    target.range.start.offset !== target.range.end.offset ||
    !target.inlineMarkups?.length
  ) {
    return null
  }
  return {
    filePath: target.range.filePath,
    offset: target.range.start.offset,
    sourceRevision: state.workspace.sourceRevision,
    inlineMarkups: target.inlineMarkups
  }
}

export function createDocumentInlineMarkupBreakInput({
  state,
  fallback
}: {
  state: EditorState
  fallback: DocumentInlineMarkupBreakTarget | null
}): DocumentInlineMarkupBreakInput | null {
  const range = state.selectedSourceRange
  if (
    !range ||
    range.start.offset !== range.end.offset ||
    state.documentComposition ||
    state.documentNodeDragPreview ||
    state.sourceLensPreview
  ) {
    return null
  }
  const source = state.workspace.files[range.filePath]?.contents
  if (source === undefined) return null

  const projection = readActiveDocumentInlineMarkupSourceProjection(state)
  const inlineMarkups =
    projection?.filePath === range.filePath
      ? projection.markups
      : (
          fallback &&
          fallback.filePath === range.filePath &&
          fallback.offset === range.start.offset &&
          fallback.sourceRevision === state.workspace.sourceRevision
        )
        ? fallback.inlineMarkups
        : null
  if (!inlineMarkups) return null

  const plan = createDocumentInlineMarkupBreakPlan({
    source,
    filePath: range.filePath,
    offset: range.start.offset,
    inlineMarkups,
    breakText: '\n\n'
  })
  return plan
    ? {
        expectedSource: source,
        expectedSelection: {
          start: range.start.offset,
          end: range.end.offset
        },
        plan
      }
    : null
}
