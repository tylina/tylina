import type { SourceRange } from '@tylina/document-intelligence'
import {
  createCollapsedSourceRange,
  createDocumentTextInputIntent,
  lineEndOffset,
  lineStartOffset,
  nextSourceOffset,
  previousDocumentWordBoundaryOffset,
  previousSourceOffset
} from '../source-text'
import {
  createSourceRangeForSelection,
  createSourceSelectionForRange,
  type SourceSelection
} from '../source-pane'
import {
  isDocumentCompositionPreviewPatch,
  isSourceLensPreviewPatch
} from '../pending-source-patch'
import { isCollapsedSourceRange } from '../source-range'
import type {
  DocumentCompositionPreviewPatch,
  DocumentDeletionGranularity,
  EditorState
} from '../types'
import { applyEditorSourcePatch } from './source-result'

const DOCUMENT_ANCHOR_PLACEHOLDER = '\u00A0'

export function applyDocumentTextInput(state: EditorState, text: string): EditorState {
  if (!text) {
    return state
  }

  const selection = createEditableDocumentSelection(state)
  if (!selection) {
    return state
  }

  const intent = createDocumentTextInputIntent(state.source, selection, text)
  return applyDocumentSourceReplacement(state, intent.replacement, intent.selection, {
    historyGroup: intent.historyGroup
  })
}

export function applyDocumentInsertLineBelow(state: EditorState): EditorState {
  const selection = createEditableDocumentSelection(state)
  if (!selection) {
    return state
  }

  const insertionOffset = lineEndOffset(state.source, selection.end)
  return applyDocumentSourceReplacement(state, '\n', {
    start: insertionOffset,
    end: insertionOffset
  })
}

export function applyDocumentCompositionCommit(
  state: EditorState,
  text: string
): EditorState {
  if (isDocumentCompositionPreviewPatch(state.pendingSourcePatch)) {
    return commitDocumentCompositionPreview(state, text)
  }

  if (!text) {
    return state
  }

  return applyDocumentSourceReplacement(state, text)
}

export function applyDocumentCompositionPreview(
  state: EditorState,
  text: string
): EditorState {
  if (isSourceLensPreviewPatch(state.pendingSourcePatch)) {
    return state
  }

  if (!text) {
    return applyDocumentCompositionCancel(state)
  }

  const activePatch = isDocumentCompositionPreviewPatch(state.pendingSourcePatch)
    ? state.pendingSourcePatch
    : null
  const originalSource = activePatch?.originalSource ?? state.source
  const editableSelection = activePatch ? null : createEditableDocumentSelection(state)
  const sourceRange =
    activePatch?.sourceRange ??
    (editableSelection
      ? createSourceRangeForSelection({
          source: originalSource,
          mainFilePath: state.workspace.mainFilePath,
          selection: editableSelection
        })
      : null)

  if (!sourceRange) {
    return state
  }

  const selection = createSourceSelectionForRange({
    source: originalSource,
    mainFilePath: state.workspace.mainFilePath,
    selectedSourceRange: sourceRange
  })

  if (!selection) {
    return state
  }

  const draftSource =
    originalSource.slice(0, selection.start) +
    text +
    originalSource.slice(selection.end)
  const selectedSourceRange = createCollapsedSourceRange({
    source: draftSource,
    mainFilePath: state.workspace.mainFilePath,
    offset: selection.start + text.length
  })
  const pendingSourcePatch: DocumentCompositionPreviewPatch = activePatch
    ? {
        ...activePatch,
        draftSource,
        selectedSourceRange
      }
    : {
        kind: 'document-composition-preview',
        originalSource,
        draftSource,
        sourceRange,
        selectedSourceRange,
        originalPreview: state.preview,
        originalRenderGeneration: state.workspace.renderGeneration,
        originalCompileStatus: state.compileStatus,
        originalSelectedRenderedPositions: state.selectedRenderedPositions.map((position) => ({
          ...position
        })),
        originalSelectedRenderedSelectionBoxes: state.selectedRenderedSelectionBoxes.map(
          (box) => ({ ...box })
        )
      }

  return {
    ...state,
    source: draftSource,
    pendingSourcePatch,
    compileError: null,
    selectedSourceRange,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: null,
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: []
  }
}

export function applyDocumentCompositionCancel(state: EditorState): EditorState {
  if (!isDocumentCompositionPreviewPatch(state.pendingSourcePatch)) {
    return state
  }

  const patch = state.pendingSourcePatch

  return {
    ...state,
    source: patch.originalSource,
    workspace: {
      ...state.workspace,
      renderGeneration: patch.originalRenderGeneration
    },
    pendingSourcePatch: null,
    compileStatus: patch.originalCompileStatus,
    compileError: null,
    selectedSourceRange: patch.sourceRange,
    selectionLadderStack: [],
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: patch.originalSelectedRenderedPositions.map((position) => ({
      ...position
    })),
    selectedRenderedSelectionBoxes: patch.originalSelectedRenderedSelectionBoxes.map((box) => ({
      ...box
    })),
    preview: patch.originalPreview
  }
}

export function applyDocumentBackspace(
  state: EditorState,
  granularity: DocumentDeletionGranularity = 'character'
): EditorState {
  const selection = createEditableDocumentSelection(state)
  if (!selection) {
    return state
  }

  if (selection.start !== selection.end) {
    return applyDocumentSourceReplacement(state, '', selection)
  }

  if (selection.start === 0) {
    return state
  }

  const emptyStructureDegradeRange = createEmptyDocumentStructureBackspaceDegradeRange(
    state.source,
    selection.start
  )
  if (emptyStructureDegradeRange) {
    return applyDocumentSourceReplacement(state, '', emptyStructureDegradeRange)
  }

  const previousOffset =
    granularity === 'word'
      ? previousDocumentWordBoundaryOffset(state.source, selection.start)
      : previousSourceOffset(state.source, selection.start)
  const deletionStart =
    previousOffset === selection.start
      ? previousSourceOffset(state.source, selection.start)
      : previousOffset

  return applyDocumentSourceReplacement(state, '', {
    start: deletionStart,
    end: selection.end
  })
}

export function applyDocumentDelete(state: EditorState): EditorState {
  const selection = createEditableDocumentSelection(state)
  if (!selection) {
    return state
  }

  if (selection.start !== selection.end) {
    return applyDocumentSourceReplacement(state, '', selection)
  }

  if (selection.end === state.source.length) {
    return state
  }

  return applyDocumentSourceReplacement(state, '', {
    start: selection.start,
    end: nextSourceOffset(state.source, selection.end)
  })
}

export function applyDocumentCut(state: EditorState): EditorState {
  const selection = createEditableDocumentSelection(state)
  if (!selection || selection.start === selection.end) {
    return state
  }

  return applyDocumentSourceReplacement(state, '', selection)
}

export function applyDocumentPaste(state: EditorState, text: string): EditorState {
  if (!text) {
    return state
  }

  return applyDocumentSourceReplacement(state, text)
}

export function applyDocumentSourceReplacement(
  state: EditorState,
  replacement: string,
  replacementSelection = createEditableDocumentSelection(state),
  {
    historyGroup
  }: {
    historyGroup?: string
  } = {}
): EditorState {
  if (!replacementSelection) {
    return state
  }

  const nextSource =
    state.source.slice(0, replacementSelection.start) +
    replacement +
    state.source.slice(replacementSelection.end)

  if (nextSource === state.source) {
    return state
  }

  const caretOffset = replacementSelection.start + replacement.length
  const selectedSourceRange = createCollapsedSourceRange({
    source: nextSource,
    mainFilePath: state.workspace.mainFilePath,
    offset: caretOffset
  })

  const anchorSource =
    createDocumentAnchorPreviewSource(nextSource, selectedSourceRange) ??
    createDocumentTrailingWhitespaceAnchorPreviewSource(nextSource, selectedSourceRange)

  return applyEditorSourcePatch(state, {
    selectedSourceRange,
    source: nextSource,
    pendingSourcePatch: anchorSource
      ? {
          kind: 'document-anchor-preview',
          selectedSourceRange,
          anchorSource,
          ...(historyGroup ? { historyGroup } : {})
        }
      : {
          selectedSourceRange,
          ...(historyGroup ? { historyGroup } : {})
        }
  })
}

export function createDocumentPlaceholderAnchorPreviewSource(
  source: string,
  selectedSourceRange: SourceRange
): string | null {
  const anchorSource = createDocumentAnchorPreviewSource(source, selectedSourceRange)
  if (anchorSource) {
    return anchorSource
  }

  if (!isCollapsedSourceRange(selectedSourceRange)) {
    return null
  }

  const offset = selectedSourceRange.start.offset
  return source.slice(0, offset) + DOCUMENT_ANCHOR_PLACEHOLDER + source.slice(offset)
}

export function createDocumentTrailingWhitespaceAnchorPreviewSource(
  source: string,
  selectedSourceRange: SourceRange
): string | null {
  if (!isCollapsedSourceRange(selectedSourceRange)) {
    return null
  }

  const offset = selectedSourceRange.start.offset
  if (!isHorizontalWhitespace(source.slice(previousSourceOffset(source, offset), offset))) {
    return null
  }

  const lineAfterCaret = source.slice(offset, lineEndOffset(source, offset))
  if (lineAfterCaret.trim().length > 0) {
    return null
  }

  return createDocumentPlaceholderAnchorPreviewSource(source, selectedSourceRange)
}

export function createDocumentAnchorPreviewSource(
  source: string,
  selectedSourceRange: SourceRange
): string | null {
  if (!isCollapsedSourceRange(selectedSourceRange)) {
    return null
  }

  const offset = selectedSourceRange.start.offset
  const anchorPreviewKind = emptyDocumentStructureAnchorPreviewKind(source, offset)
  if (!anchorPreviewKind) {
    return null
  }

  const anchorText =
    anchorPreviewKind === 'term-list'
      ? `${DOCUMENT_ANCHOR_PLACEHOLDER}: `
      : DOCUMENT_ANCHOR_PLACEHOLDER
  return source.slice(0, offset) + anchorText + source.slice(offset)
}

export function createEmptyDocumentStructureBackspaceDegradeRange(
  source: string,
  offset: number
): SourceSelection | null {
  const lineStart = lineStartOffset(source, offset)
  const lineEnd = lineEndOffset(source, offset)
  if (source.slice(offset, lineEnd).trim().length > 0) {
    return null
  }

  const lineBeforeCaret = source.slice(lineStart, offset)
  const markerMatch = lineBeforeCaret.match(/^([ \t]*)(?:=+|[-+/])[ \t]+$/u)
  if (!markerMatch) {
    return null
  }

  const indentationLength = markerMatch[1]?.length ?? 0
  return {
    start: lineStart + indentationLength,
    end: offset
  }
}

export function createEditableDocumentSelection(state: EditorState): SourceSelection | null {
  if (!isDocumentEditingSurfaceActive(state)) {
    return null
  }

  if (state.documentInvisibleSourceTarget) {
    return null
  }

  return createSourceSelectionForRange({
    source: state.source,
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

function isHorizontalWhitespace(value: string): boolean {
  return (
    value.length > 0 &&
    [...value].every((character) => character === ' ' || character === '\t')
  )
}

type EmptyDocumentStructureAnchorPreviewKind = 'plain-text-slot' | 'term-list'

function emptyDocumentStructureAnchorPreviewKind(
  source: string,
  offset: number
): EmptyDocumentStructureAnchorPreviewKind | null {
  const lineStart = lineStartOffset(source, offset)
  const lineEnd = lineEndOffset(source, offset)
  const lineBeforeCaret = source.slice(lineStart, offset)
  const lineAfterCaret = source.slice(offset, lineEnd)
  if (lineAfterCaret.trim().length > 0) {
    return null
  }

  if (/^[ \t]*\/[ \t]+$/u.test(lineBeforeCaret)) {
    return 'term-list'
  }

  if (/^[ \t]*$/u.test(lineBeforeCaret) && /^[ \t]*$/u.test(lineAfterCaret)) {
    return 'plain-text-slot'
  }

  return /^(?:[ \t]*=+[ \t]+|[ \t]*[-+][ \t]+)$/u.test(lineBeforeCaret)
    ? 'plain-text-slot'
    : null
}

function commitDocumentCompositionPreview(state: EditorState, text: string): EditorState {
  if (!isDocumentCompositionPreviewPatch(state.pendingSourcePatch)) {
    return state
  }

  if (!text) {
    return applyDocumentCompositionCancel(state)
  }

  const patch = state.pendingSourcePatch
  const selection = createSourceSelectionForRange({
    source: patch.originalSource,
    mainFilePath: state.workspace.mainFilePath,
    selectedSourceRange: patch.sourceRange
  })

  if (!selection) {
    return applyDocumentCompositionCancel(state)
  }

  const source =
    patch.originalSource.slice(0, selection.start) +
    text +
    patch.originalSource.slice(selection.end)
  const selectedSourceRange = createCollapsedSourceRange({
    source,
    mainFilePath: state.workspace.mainFilePath,
    offset: selection.start + text.length
  })

  return {
    ...state,
    source,
    workspace: {
      ...state.workspace,
      renderGeneration: patch.originalRenderGeneration
    },
    pendingSourcePatch:
      source === patch.originalSource
        ? null
        : {
            selectedSourceRange
          },
    compileStatus: patch.originalCompileStatus,
    compileError: null,
    selectedSourceRange,
    selectionLadderStack: [],
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: [],
    preview: patch.originalPreview
  }
}
