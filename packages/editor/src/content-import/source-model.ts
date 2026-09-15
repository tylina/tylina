import { CONTENT_INPUT_FORMATS } from '@tylina/document-intelligence'
import {
  MARKDOWN_CLIPBOARD_MIME,
  OFFICE_MATHML_CLIPBOARD_MIMES,
  TEX_CLIPBOARD_MIMES,
  TYLINA_TYPST_SOURCE_MIME,
  VSCODE_COPY_METADATA_MIME,
  VSCODE_EDITOR_DATA_MIME,
  type EditorClipboardPayload,
  type EditorClipboardRepresentation
} from '@tylina/editor-host/clipboard'
import { prepareHtmlToMarkdown } from '../clipboard/html-to-markdown'
import type { EditorState } from '../editor/state'
import type { SourceIngestionResult } from '@tylina/document-formats/ingestion'
import type { WorkspacePreparedResource } from '@tylina/editor-host/workspace-persistence'

export interface ContentImportSourceTab {
  id: string
  label: string
  text: string
  mimeType: string | null
  formatHint: ContentImportSourceFormat | null
  selectedFormat: ContentImportSourceFormat
  codeEditor: boolean
  codeEditorLanguage?: string
  ingestion?: SourceIngestionResult
  resources?: WorkspacePreparedResource[]
}

export const CONTENT_IMPORT_SOURCE_FORMATS = [
  ...CONTENT_INPUT_FORMATS,
  'mathml'
] as const

export type ContentImportSourceFormat =
  (typeof CONTENT_IMPORT_SOURCE_FORMATS)[number]

export interface ContentImportTarget {
  surface: 'document' | 'source' | 'preamble'
  filePath: string
  startOffset: number
  endOffset: number
  expectedSource: string
  expectedRevision: number
}

export function captureDocumentContentImportTarget(
  state: EditorState
): ContentImportTarget | null {
  const range = state.selectedSourceRange
  if (range) {
    const source = state.workspace.files[range.filePath]?.contents
    if (source !== undefined) {
      return {
        surface: 'document',
        filePath: range.filePath,
        startOffset: range.start.offset,
        endOffset: range.end.offset,
        expectedSource: source,
        expectedRevision: state.workspace.sourceRevision
      }
    }
  }

  const filePath = state.workspace.mainFilePath
  const source = state.workspace.files[filePath]?.contents
  if (source === undefined) return null
  return {
    surface: 'document',
    filePath,
    startOffset: source.length,
    endOffset: source.length,
    expectedSource: source,
    expectedRevision: state.workspace.sourceRevision
  }
}

export function createBlankContentImportSource({
  id,
  label
}: {
  id: string
  label: string
}): ContentImportSourceTab {
  return {
    id,
    label,
    text: '',
    mimeType: null,
    formatHint: null,
    selectedFormat: 'plain',
    codeEditor: false
  }
}

export function createFileContentImportSource({
  id,
  fileName,
  text,
  format,
  ingestion,
  resources
}: {
  id: string
  fileName: string
  text: string
  format: ContentImportSourceFormat
  ingestion?: SourceIngestionResult
  resources?: WorkspacePreparedResource[]
}): ContentImportSourceTab {
  return {
    id,
    label: fileName,
    text,
    mimeType: null,
    formatHint: format,
    selectedFormat: format,
    codeEditor: false,
    ...(ingestion ? { ingestion } : {}),
    ...(resources?.length ? { resources } : {})
  }
}

export function createClipboardContentImportSources({
  payload,
  createId,
  emptyLabel
}: {
  payload: EditorClipboardPayload
  createId(): string
  emptyLabel: string
}): { sources: ContentImportSourceTab[]; activeSourceId: string } {
  const representations = clipboardRepresentations(payload)
  const sources = representations.map((representation) => {
    const formatHint = formatHintForRepresentation(representation.mimeType, payload)
    return {
      id: createId(),
      label: representation.mimeType,
      text: representation.text,
      mimeType: representation.mimeType,
      formatHint,
      selectedFormat: formatHint ?? 'plain',
      codeEditor: representation.mimeType === 'text/plain' && Boolean(payload.codeEditor),
      ...(representation.mimeType === 'text/plain' && payload.codeEditorLanguage
        ? { codeEditorLanguage: payload.codeEditorLanguage }
        : {})
    }
  })
  if (sources.length === 0) {
    const source = createBlankContentImportSource({ id: createId(), label: emptyLabel })
    return { sources: [source], activeSourceId: source.id }
  }
  const active = preferredClipboardRepresentation(payload, sources) ?? sources[0]
  return { sources, activeSourceId: active.id }
}

export function clipboardPayloadForContentImportSource(
  source: ContentImportSourceTab
): EditorClipboardPayload | null {
  if (!source.mimeType) return null
  const base: EditorClipboardPayload = {
    plainText: source.mimeType === 'text/plain' ? source.text : '',
    html: source.mimeType === 'text/html' ? source.text : ''
  }
  if (source.mimeType === TYLINA_TYPST_SOURCE_MIME) base.typstSource = source.text
  if (source.mimeType === MARKDOWN_CLIPBOARD_MIME) base.markdownText = source.text
  if ((TEX_CLIPBOARD_MIMES as readonly string[]).includes(source.mimeType)) {
    base.texSource = source.text
  }
  if ((OFFICE_MATHML_CLIPBOARD_MIMES as readonly string[]).includes(source.mimeType)) {
    base.officeMathml = source.text
  }
  if (source.codeEditor) base.codeEditor = true
  if (source.codeEditorLanguage) base.codeEditorLanguage = source.codeEditorLanguage
  return base
}

function clipboardRepresentations(
  payload: EditorClipboardPayload
): EditorClipboardRepresentation[] {
  if (payload.representations?.length) {
    return deduplicate(payload.representations.filter(isContentImportRepresentation))
  }
  return deduplicate([
    ...(payload.plainText ? [{ mimeType: 'text/plain', text: payload.plainText }] : []),
    ...(payload.html ? [{ mimeType: 'text/html', text: payload.html }] : []),
    ...(payload.typstSource !== undefined
      ? [{ mimeType: TYLINA_TYPST_SOURCE_MIME, text: payload.typstSource }]
      : []),
    ...(payload.markdownText !== undefined
      ? [{ mimeType: MARKDOWN_CLIPBOARD_MIME, text: payload.markdownText }]
      : []),
    ...(payload.texSource !== undefined
      ? [{ mimeType: TEX_CLIPBOARD_MIMES[0], text: payload.texSource }]
      : []),
    ...(payload.officeMathml !== undefined
      ? [{ mimeType: OFFICE_MATHML_CLIPBOARD_MIMES[0], text: payload.officeMathml }]
      : [])
  ])
}

function isContentImportRepresentation(
  representation: EditorClipboardRepresentation
): boolean {
  const { mimeType } = representation
  return mimeType === 'text/plain' ||
    mimeType === 'text/html' ||
    mimeType === TYLINA_TYPST_SOURCE_MIME ||
    mimeType === MARKDOWN_CLIPBOARD_MIME ||
    mimeType === VSCODE_COPY_METADATA_MIME ||
    mimeType === VSCODE_EDITOR_DATA_MIME ||
    (TEX_CLIPBOARD_MIMES as readonly string[]).includes(mimeType) ||
    (OFFICE_MATHML_CLIPBOARD_MIMES as readonly string[]).includes(mimeType)
}

function deduplicate(
  representations: readonly EditorClipboardRepresentation[]
): EditorClipboardRepresentation[] {
  const seen = new Set<string>()
  return representations.filter(({ mimeType }) => {
    if (seen.has(mimeType)) return false
    seen.add(mimeType)
    return true
  })
}

function formatHintForRepresentation(
  mimeType: string,
  payload: EditorClipboardPayload
): ContentImportSourceFormat | null {
  if (mimeType === TYLINA_TYPST_SOURCE_MIME) return 'typst'
  if (mimeType === MARKDOWN_CLIPBOARD_MIME) return 'markdown'
  if ((TEX_CLIPBOARD_MIMES as readonly string[]).includes(mimeType)) return 'tex'
  if ((OFFICE_MATHML_CLIPBOARD_MIMES as readonly string[]).includes(mimeType)) return 'mathml'
  if (mimeType === 'text/html') return 'html'
  if (mimeType !== 'text/plain') return 'plain'
  if (payload.codeEditorLanguage === 'typst') return 'typst'
  if (
    payload.codeEditorLanguage === 'markdown' ||
    payload.codeEditorLanguage === 'md'
  ) {
    return 'markdown'
  }
  if (
    payload.codeEditorLanguage === 'tex' ||
    payload.codeEditorLanguage === 'latex'
  ) {
    return 'tex'
  }
  return payload.codeEditor ? 'plain' : null
}

function preferredClipboardRepresentation(
  payload: EditorClipboardPayload,
  sources: readonly ContentImportSourceTab[]
): ContentImportSourceTab | undefined {
  const find = (mimeType: string): ContentImportSourceTab | undefined =>
    sources.find((source) => source.mimeType === mimeType)
  if (payload.typstSource !== undefined) return find(TYLINA_TYPST_SOURCE_MIME)
  if (payload.markdownText !== undefined) return find(MARKDOWN_CLIPBOARD_MIME)
  if (payload.texSource !== undefined) {
    return sources.find((source) =>
      source.mimeType !== null &&
      (TEX_CLIPBOARD_MIMES as readonly string[]).includes(source.mimeType)
    )
  }
  if (payload.codeEditor) return find('text/plain')
  if (payload.officeMathml !== undefined) {
    return sources.find((source) =>
      source.mimeType !== null &&
      (OFFICE_MATHML_CLIPBOARD_MIMES as readonly string[]).includes(source.mimeType)
    )
  }
  if (payload.html) {
    const prepared = prepareHtmlToMarkdown(payload.html)
    if (prepared.fidelity === 'lossless' && prepared.hasRichSemantics) {
      return find('text/html')
    }
  }
  return find('text/plain')
}
