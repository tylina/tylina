import {
  type SourceRange,
  type WorkspaceState
} from '@tylina/document-intelligence'
import {
  createSourceEditorDocument,
  type SourceEditorDocument
} from '../source-editor/model'
import { createSourcePositionForOffset } from './source-text'

export interface SourceSelection {
  start: number
  end: number
}

export interface SourcePaneState {
  filePath: string
  document: SourceEditorDocument
  source: string
  sourceSelection: SourceSelection | null
}

export interface SourcePaneSelectionScrollMetrics {
  currentScrollTop: number
  clientHeight: number
  lineHeight: number
  paddingTop: number
  paddingBottom: number
}

export interface SourcePaneEditorState {
  source: string
  activeSourceFilePath: string
  workspace: WorkspaceState
  selectedSourceRange: SourceRange | null
}

export function createSourceSelectionForRange({
  source,
  mainFilePath,
  selectedSourceRange
}: {
  source: string
  mainFilePath: string
  selectedSourceRange: SourceRange | null
}): SourceSelection | null {
  if (!selectedSourceRange) {
    return null
  }

  if (
    selectedSourceRange.filePath !== mainFilePath ||
    selectedSourceRange.start.path !== mainFilePath ||
    selectedSourceRange.end.path !== mainFilePath
  ) {
    return null
  }

  const start = selectedSourceRange.start.offset
  const end = selectedSourceRange.end.offset
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end < start ||
    end > source.length
  ) {
    return null
  }

  return { start, end }
}

export function createSelectedSourceText({
  source,
  mainFilePath,
  selectedSourceRange
}: {
  source: string
  mainFilePath: string
  selectedSourceRange: SourceRange | null
}): string | null {
  const selection = createSourceSelectionForRange({ source, mainFilePath, selectedSourceRange })
  if (!selection || selection.start === selection.end) {
    return null
  }

  return source.slice(selection.start, selection.end)
}

export function createSelectedWorkspaceSourceText({
  workspace,
  selectedSourceRange
}: {
  workspace: WorkspaceState
  selectedSourceRange: SourceRange | null
}): string | null {
  if (!selectedSourceRange) {
    return null
  }

  const source = workspace.files[selectedSourceRange.filePath]?.contents
  if (source === undefined) {
    return null
  }

  const selection = createSourceSelectionForRange({
    source,
    mainFilePath: selectedSourceRange.filePath,
    selectedSourceRange
  })
  if (!selection || selection.start === selection.end) {
    return null
  }

  return source.slice(selection.start, selection.end)
}

export function createSourcePaneState(state: SourcePaneEditorState): SourcePaneState {
  const selectedFilePath = state.selectedSourceRange?.filePath
  const filePath =
    selectedFilePath && state.workspace.files[selectedFilePath]
      ? selectedFilePath
      : state.workspace.files[state.activeSourceFilePath]
        ? state.activeSourceFilePath
        : state.workspace.mainFilePath
  const source =
    filePath === state.workspace.mainFilePath
      ? state.source
      : state.workspace.files[filePath]?.contents ?? ''
  const selectedSourceRange =
    state.selectedSourceRange?.filePath === filePath ? state.selectedSourceRange : null
  const document = {
    ...createSourceEditorDocument({
      workspace: state.workspace,
      filePath
    }),
    text: source
  }

  return {
    filePath,
    document,
    source,
    sourceSelection: createSourceSelectionForRange({
      source,
      mainFilePath: filePath,
      selectedSourceRange
    })
  }
}

export function createSourcePaneSelectionScrollTop({
  source,
  selection,
  currentScrollTop,
  clientHeight,
  lineHeight,
  paddingTop,
  paddingBottom
}: {
  source: string
  selection: SourceSelection
} & SourcePaneSelectionScrollMetrics): number {
  if (
    !Number.isFinite(currentScrollTop) ||
    !Number.isFinite(clientHeight) ||
    !Number.isFinite(lineHeight) ||
    !Number.isFinite(paddingTop) ||
    !Number.isFinite(paddingBottom) ||
    clientHeight <= 0 ||
    lineHeight <= 0
  ) {
    return currentScrollTop
  }

  const sourceLength = source.length
  const selectionStart = Math.min(
    Math.max(Math.min(selection.start, selection.end), 0),
    sourceLength
  )
  const lineIndex = countSourceLinesBeforeOffset(source, selectionStart)
  const lineCount = countSourceLinesBeforeOffset(source, sourceLength) + 1
  const lineTop = paddingTop + lineIndex * lineHeight
  const lineBottom = lineTop + lineHeight
  const viewportMargin = Math.max(lineHeight * 2, paddingTop, paddingBottom)
  const visibleTop = currentScrollTop + viewportMargin
  const visibleBottom = currentScrollTop + clientHeight - viewportMargin
  const maxScrollTop = Math.max(
    0,
    paddingTop + lineCount * lineHeight + paddingBottom - clientHeight
  )

  if (lineTop < visibleTop) {
    return Math.max(0, Math.min(maxScrollTop, lineTop - viewportMargin))
  }

  if (lineBottom > visibleBottom) {
    return Math.max(0, Math.min(maxScrollTop, lineBottom - clientHeight + viewportMargin))
  }

  return currentScrollTop
}

export function createSourceRangeForSelection({
  source,
  mainFilePath,
  selection
}: {
  source: string
  mainFilePath: string
  selection: SourceSelection
}): SourceRange | null {
  const { start, end } = selection
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end < start ||
    end > source.length
  ) {
    return null
  }

  return {
    filePath: mainFilePath,
    start: createSourcePositionForOffset({ source, path: mainFilePath, offset: start }),
    end: createSourcePositionForOffset({ source, path: mainFilePath, offset: end })
  }
}

export function createSourceRangeBetweenSourceRanges({
  source,
  anchorRange,
  focusRange
}: {
  source: string
  anchorRange: SourceRange
  focusRange: SourceRange
}): SourceRange | null {
  if (anchorRange.filePath !== focusRange.filePath) {
    return null
  }

  const start = Math.min(
    anchorRange.start.offset,
    anchorRange.end.offset,
    focusRange.start.offset,
    focusRange.end.offset
  )
  const end = Math.max(
    anchorRange.start.offset,
    anchorRange.end.offset,
    focusRange.start.offset,
    focusRange.end.offset
  )

  return createSourceRangeForSelection({
    source,
    mainFilePath: anchorRange.filePath,
    selection: { start, end }
  })
}

function countSourceLinesBeforeOffset(source: string, offset: number): number {
  let lineCount = 0
  const boundedOffset = Math.min(Math.max(offset, 0), source.length)
  for (let index = 0; index < boundedOffset; index += 1) {
    if (source.charCodeAt(index) === 10) {
      lineCount += 1
    }
  }
  return lineCount
}
