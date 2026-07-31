import {
  documentMarkerInputKind,
  encodeDocumentLiteralInput,
  type DocumentInlineMarkup,
  type DocumentProgressiveInputKind,
  type SourceCommandPlan
} from '@tylina/document-intelligence'

import type { EditorState } from '../editor/state'

export const DOCUMENT_PARAGRAPH_BREAK_PENDING_SOURCE = '~'

export interface PlannedInputSession {
  id: number
  kind: 'marker' | 'textBoundary'
  historyGroup?: 'finish'
  filePath: string
  startOffset: number
  typedInitialText: string
  initialSource: string
  expectedSource: string
  requestedWorkspaceSource: string
  plan: import('@tylina/document-intelligence').SourceEditPlan | null
  validationRequestId: number
}

export interface ListContinuationSession {
  id: number
  filePath: string
  pendingSource: string
  paragraph: boolean
  insertionStartOffset: number
  insertionEndOffset: number
  requestStartOffset: number
  requestEndOffset: number
}

export interface ListContinuationState {
  source: string
  startOffset: number
  endOffset: number
  selection: { start: number; end: number }
}

export interface ProgressiveInputSession {
  id: number
  filePath: string
  startOffset: number
  kind: DocumentProgressiveInputKind
  typedText: string
  expectedSource: string
  requestId: number
}

export interface TextInputPlanningTarget {
  filePath: string
  offset: number
  sourceRevision: number
  inlineRaw?: DocumentInlineMarkup
}

export function createProgressiveInputStart(
  state: EditorState,
  text: string
): {
  filePath: string
  startOffset: number
  kind: DocumentProgressiveInputKind
  synchronousText: string
} | null {
  const range = state.selectedSourceRange
  const kind = progressiveInputKind(text)
  if (
    !kind ||
    !range ||
    range.start.offset !== range.end.offset ||
    state.documentComposition ||
    state.documentNodeDragPreview ||
    state.sourceLensPreview
  ) return null
  return {
    filePath: range.filePath,
    startOffset: range.start.offset,
    kind,
    synchronousText: synchronousProgressiveText(kind, text)
  }
}

export function synchronousProgressiveText(
  _kind: DocumentProgressiveInputKind,
  text: string
): string {
  return encodeDocumentLiteralInput(text)
}

export function canonicalProgressiveText(
  kind: DocumentProgressiveInputKind,
  typedText: string
): string {
  if (!typedText) return ''
  return synchronousProgressiveText(kind, typedText)
}

export function progressiveSessionMatchesCurrentState(
  session: ProgressiveInputSession,
  state: EditorState
): boolean {
  const range = state.selectedSourceRange
  const source = state.workspace.files[session.filePath]?.contents
  const endOffset = session.startOffset + session.expectedSource.length
  return Boolean(
    range &&
      source !== undefined &&
      range.filePath === session.filePath &&
      range.start.offset === endOffset &&
      range.end.offset === endOffset &&
      source.slice(session.startOffset, endOffset) === session.expectedSource
  )
}

export function progressiveSessionOwnsCurrentState(
  session: ProgressiveInputSession,
  state: EditorState
): boolean {
  if (progressiveSessionMatchesCurrentState(session, state)) return true
  const range = state.selectedSourceRange
  const source = state.workspace.files[session.filePath]?.contents
  const endOffset = session.startOffset + session.expectedSource.length
  return Boolean(
    range &&
      source !== undefined &&
      range.filePath === session.filePath &&
      range.start.offset === session.startOffset &&
      range.end.offset === endOffset &&
      source.slice(session.startOffset, endOffset) === session.expectedSource
  )
}

export function progressiveSessionMatchesComposition(
  session: ProgressiveInputSession,
  state: EditorState
): boolean {
  const composition = state.documentComposition
  const endOffset = session.startOffset + session.expectedSource.length
  return Boolean(
    composition &&
      composition.filePath === session.filePath &&
      composition.sourceRange.filePath === session.filePath &&
      composition.sourceRange.start.offset === endOffset &&
      composition.sourceRange.end.offset === endOffset &&
      composition.originalSource.slice(session.startOffset, endOffset) ===
        session.expectedSource
  )
}

export function createListContinuationStart(
  state: EditorState
): { filePath: string; offset: number; source: string } | null {
  const range = state.selectedSourceRange
  const source = range ? state.workspace.files[range.filePath]?.contents : undefined
  if (
    !range ||
    source === undefined ||
    range.start.offset !== range.end.offset ||
    state.documentComposition ||
    state.documentNodeDragPreview ||
    state.sourceLensPreview
  ) return null
  return { filePath: range.filePath, offset: range.start.offset, source }
}

export function readListContinuationState(
  session: ListContinuationSession,
  state: EditorState
): ListContinuationState | null {
  const range = state.selectedSourceRange
  const source = state.workspace.files[session.filePath]?.contents
  if (
    !range ||
    source === undefined ||
    range.filePath !== session.filePath ||
    range.start.offset !== range.end.offset ||
    range.end.offset < session.insertionEndOffset ||
    source.slice(session.insertionStartOffset, session.insertionEndOffset) !==
      session.pendingSource ||
    source.slice(session.insertionEndOffset, range.end.offset).includes('\n')
  ) return null
  return {
    source,
    startOffset: session.requestStartOffset,
    endOffset: session.requestEndOffset,
    selection: {
      start: range.start.offset,
      end: range.end.offset
    }
  }
}

export function rebaseListContinuationPlanSelection({
  plan,
  acceptedTailLength
}: {
  plan: SourceCommandPlan
  acceptedTailLength: number
}): SourceCommandPlan {
  return {
    ...plan,
    selectionStartOffset: plan.selectionStartOffset + acceptedTailLength,
    selectionEndOffset: plan.selectionEndOffset + acceptedTailLength
  }
}

export function createPlannedInputStart(
  state: EditorState,
  text: string,
  textInputTarget: TextInputPlanningTarget | null
): {
  filePath: string
  startOffset: number
  kind: PlannedInputSession['kind']
  usesTextInputTarget: boolean
  synchronousText: string
  documentInputKind?: DocumentProgressiveInputKind
} | null {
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
  const markerKind = documentMarkerInputKind(text)
  if (markerKind) {
    return {
      filePath: range.filePath,
      startOffset: range.start.offset,
      kind: 'marker',
      usesTextInputTarget: false,
      synchronousText: encodeDocumentLiteralInput(text),
      documentInputKind: markerKind
    }
  }
  const textInputStart = createTextInputPlanningStart(
    state,
    text,
    textInputTarget,
    false
  )
  return textInputStart
    ? {
        ...textInputStart,
        kind: 'textBoundary',
        usesTextInputTarget: true,
        synchronousText: encodeDocumentLiteralInput(text)
      }
    : null
}

export function createTextInputPlanningStart(
  state: EditorState,
  text: string,
  target: TextInputPlanningTarget | null,
  allowComposition: boolean
): { filePath: string; startOffset: number } | null {
  if (
    !target ||
    !text ||
    text.includes('\n') ||
    state.workspace.sourceRevision !== target.sourceRevision ||
    state.documentNodeDragPreview ||
    state.sourceLensPreview
  ) {
    return null
  }

  const range = allowComposition && state.documentComposition
    ? state.documentComposition.sourceRange
    : state.selectedSourceRange
  if (
    !range ||
    range.filePath !== target.filePath ||
    range.start.offset !== target.offset ||
    range.end.offset !== target.offset
  ) {
    return null
  }

  return { filePath: target.filePath, startOffset: target.offset }
}

export function sessionMatchesCurrentState(
  session: PlannedInputSession,
  state: EditorState
): boolean {
  const range = state.selectedSourceRange
  const source = state.workspace.files[session.filePath]?.contents
  const endOffset = session.startOffset + session.expectedSource.length
  return Boolean(
    range &&
      source !== undefined &&
      range.filePath === session.filePath &&
      range.start.offset === endOffset &&
      range.end.offset === endOffset &&
      source.slice(session.startOffset, endOffset) === session.expectedSource
  )
}

export function isAppliedSourceEdit(value: unknown): value is { status: 'applied' } {
  return Boolean(
    value &&
      typeof value === 'object' &&
      'status' in value &&
      value.status === 'applied'
  )
}

function progressiveInputKind(text: string): DocumentProgressiveInputKind | null {
  if (text === '*') return 'strong'
  if (text === '_') return 'emph'
  if (text === '`') return 'raw'
  if (text === '\\') return 'escape'
  return null
}
