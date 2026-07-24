import type { WorkspaceState } from '@tylina/document-intelligence'
import { createWorkspaceSourceLanguageId } from '../editor/source-repository/source-language'
import { createSourceEditorFileUri, isSameMonacoSourceEditorUri } from './uri'

export interface LspPosition {
  line: number
  character: number
}

export interface LspRange {
  start: LspPosition
  end: LspPosition
}

export interface SourceEditorSelection {
  start: number
  end: number
}

export interface SourceEditorDocument {
  filePath: string
  uri: string
  languageId: string
  version: number
  text: string
}

export interface SourceEditorDraftDocument {
  document: SourceEditorDocument
  sourceSelection: SourceEditorSelection
}

export interface SourceEditorInsertionRequest {
  owner:
    | 'symbol-palette'
    | 'quiver'
    | 'math-editor'
    | 'table-editor'
    | 'mermaid-editor'
    | 'document-setup'
    | 'package-prefix'
    | 'theorem-insertion'
  id: number
  documentUri: string
  text: string
  /** UTF-16 caret offset inside `text`; omitted callers place it at the end. */
  selectionOffset?: number
  selection: SourceEditorSelection
}

export function createSourceEditorInsertionRequestKey(
  request: Pick<SourceEditorInsertionRequest, 'owner' | 'id'>
): string {
  return `${request.owner}:${request.id}`
}

export interface SourceEditorCaretViewportRect {
  left: number
  top: number
  right: number
  bottom: number
}

export interface SourceEditorTextModelView {
  readonly uri: { toString(): string }
  getValue(): string
  getVersionId(): number
}

export function bindSourceEditorDocumentToModel(
  document: SourceEditorDocument,
  model: SourceEditorTextModelView
): SourceEditorDocument {
  const uri = model.uri.toString()
  if (!isSameMonacoSourceEditorUri(uri, document.uri)) {
    throw new Error(`Source editor model URI does not match document: ${document.uri}`)
  }

  return {
    ...document,
    version: model.getVersionId(),
    text: model.getValue()
  }
}

export function createSourceEditorDocument({
  workspace,
  filePath
}: {
  workspace: WorkspaceState
  filePath: string
}): SourceEditorDocument {
  const file = workspace.files[filePath]
  if (!file) {
    throw new Error(`Cannot create source editor document for missing file: ${filePath}`)
  }

  return {
    filePath,
    uri: createSourceEditorUri({ workspace, filePath }),
    languageId: createWorkspaceSourceLanguageId(filePath),
    version: workspace.sourceRevision + 1,
    text: file.contents
  }
}

export function createSourceEditorDraftDocument({
  document,
  replaceRange,
  value,
  selection,
  version
}: {
  document: SourceEditorDocument
  replaceRange: SourceEditorSelection
  value: string
  selection: SourceEditorSelection
  version: number
}): SourceEditorDraftDocument {
  const replacement = normalizeSelection(document.text, replaceRange)
  const localSelection = normalizeSelection(value, selection)
  const text =
    document.text.slice(0, replacement.start) + value + document.text.slice(replacement.end)

  return {
    document: {
      ...document,
      version,
      text
    },
    sourceSelection: {
      start: replacement.start + localSelection.start,
      end: replacement.start + localSelection.end
    }
  }
}

export function createSourceEditorNativeSelection({
  sourceSelection,
  isActive
}: {
  sourceSelection: SourceEditorSelection | null
  isActive: boolean
}): SourceEditorSelection | null {
  if (!sourceSelection || !isActive) {
    return null
  }

  return sourceSelection
}

export function sourceOffsetToLspPosition(text: string, offset: number): LspPosition {
  const clampedOffset = clampTextOffset(offset, text.length)
  let line = 0
  let lineStart = 0

  for (let index = 0; index < clampedOffset; index += 1) {
    if (text[index] === '\n') {
      line += 1
      lineStart = index + 1
    }
  }

  return {
    line,
    character: clampedOffset - lineStart
  }
}

export function lspPositionToSourceOffset(text: string, position: LspPosition): number {
  const targetLine = Math.max(0, Math.trunc(position.line))
  const targetCharacter = Math.max(0, Math.trunc(position.character))
  let line = 0
  let lineStart = 0

  while (line < targetLine) {
    const nextLineBreak = text.indexOf('\n', lineStart)
    if (nextLineBreak === -1) {
      return text.length
    }
    line += 1
    lineStart = nextLineBreak + 1
  }

  const nextLineBreak = text.indexOf('\n', lineStart)
  const lineEnd = nextLineBreak === -1 ? text.length : nextLineBreak
  return lineStart + Math.min(targetCharacter, lineEnd - lineStart)
}

export function sourceSelectionToLspRange(
  text: string,
  selection: SourceEditorSelection
): LspRange {
  const normalized = normalizeSelection(text, selection)
  return {
    start: sourceOffsetToLspPosition(text, normalized.start),
    end: sourceOffsetToLspPosition(text, normalized.end)
  }
}

export function lspRangeToSourceSelection(
  text: string,
  range: LspRange
): SourceEditorSelection {
  const start = lspPositionToSourceOffset(text, range.start)
  const end = lspPositionToSourceOffset(text, range.end)
  return normalizeSelection(text, { start, end })
}

export function createSourceEditorUri({
  workspace,
  filePath
}: {
  workspace: WorkspaceState
  filePath: string
}): string {
  const normalizedRoot = normalizeFilePath(workspace.rootPath)
  const normalizedPath = normalizeFilePath(filePath)

  if (isUntitledDraftRootPath(normalizedRoot)) {
    if (normalizedPath.startsWith('/drafts/')) {
      return `untitled:///${encodePathSegments(normalizedPath.slice(1))}`
    }

    if (normalizedPath.startsWith('/untitled/')) {
      return `untitled:///${encodePathSegments(normalizedPath.slice('/untitled/'.length))}`
    }
  }

  return createSourceEditorFileUri(normalizedPath)
}

function normalizeSelection(text: string, selection: SourceEditorSelection): SourceEditorSelection {
  const start = clampTextOffset(selection.start, text.length)
  const end = clampTextOffset(selection.end, text.length)
  return {
    start: Math.min(start, end),
    end: Math.max(start, end)
  }
}

function clampTextOffset(offset: number, length: number): number {
  if (!Number.isFinite(offset)) {
    return 0
  }
  return Math.max(0, Math.min(Math.trunc(offset), length))
}

function normalizeFilePath(path: string): string {
  return path.replace(/\\/g, '/')
}

function isUntitledDraftRootPath(rootPath: string): boolean {
  const normalizedRootPath = normalizeFilePath(rootPath).replace(/\/+$/u, '')
  return normalizedRootPath === '/untitled' || normalizedRootPath.startsWith('/drafts/')
}

function encodePathSegments(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/')
}
