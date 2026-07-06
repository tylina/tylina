import {
  createSourceEditorDraftDocument,
  lspRangeToSourceSelection,
  sourceSelectionToLspRange,
  type SourceEditorDocument,
  type SourceEditorSelection,
  type LspRange
} from './source-editor-model'
import type { SourceEditorDiagnosticMarker } from './source-editor-language-service-bridge'

export interface SourceLensLanguageContext {
  document: SourceEditorDocument
  localText: string
  replaceRange: SourceEditorSelection
  sourceSelection: SourceEditorSelection
  toSourceSelection(selection: SourceEditorSelection): SourceEditorSelection
  toLocalSelection(selection: SourceEditorSelection): SourceEditorSelection | null
}

export function createSourceLensLanguageContext({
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
}): SourceLensLanguageContext {
  const normalizedReplaceRange = normalizeSelection(document.text, replaceRange)
  const draft = createSourceEditorDraftDocument({
    document,
    replaceRange: normalizedReplaceRange,
    value,
    selection,
    version
  })
  const sourceValueRange = {
    start: normalizedReplaceRange.start,
    end: normalizedReplaceRange.start + value.length
  }

  return {
    document: draft.document,
    localText: value,
    replaceRange: normalizedReplaceRange,
    sourceSelection: draft.sourceSelection,
    toSourceSelection(localSelection) {
      const normalizedLocalSelection = normalizeSelection(value, localSelection)
      return {
        start: sourceValueRange.start + normalizedLocalSelection.start,
        end: sourceValueRange.start + normalizedLocalSelection.end
      }
    },
    toLocalSelection(sourceSelection) {
      const normalizedSourceSelection = normalizeSelection(draft.document.text, sourceSelection)
      if (
        normalizedSourceSelection.start < sourceValueRange.start ||
        normalizedSourceSelection.end > sourceValueRange.end
      ) {
        return null
      }

      return {
        start: normalizedSourceSelection.start - sourceValueRange.start,
        end: normalizedSourceSelection.end - sourceValueRange.start
      }
    }
  }
}

export function localizeSourceLensCompletionResponse({
  context,
  response
}: {
  context: SourceLensLanguageContext
  response: unknown
}): unknown {
  if (Array.isArray(response)) {
    return response.map((item) => localizeSourceLensCompletionItem({ context, item }))
  }

  if (!isRecord(response) || !Array.isArray(response.items)) {
    return response
  }

  return {
    ...response,
    items: response.items.map((item) => localizeSourceLensCompletionItem({ context, item }))
  }
}

function localizeSourceLensCompletionItem({
  context,
  item
}: {
  context: SourceLensLanguageContext
  item: unknown
}): unknown {
  if (!isRecord(item)) {
    return item
  }

  const localized = { ...item }
  const textEdit = localizeSourceLensCompletionTextEdit({
    context,
    textEdit: item.textEdit
  })
  if (textEdit) {
    localized.textEdit = textEdit
  } else {
    delete localized.textEdit
  }

  const additionalTextEdits = Array.isArray(item.additionalTextEdits)
    ? item.additionalTextEdits.flatMap((edit) => {
        const localizedEdit = localizeSourceLensCompletionTextEdit({
          context,
          textEdit: edit
        })
        return localizedEdit ? [localizedEdit] : []
      })
    : []
  if (additionalTextEdits.length > 0) {
    localized.additionalTextEdits = additionalTextEdits
  } else {
    delete localized.additionalTextEdits
  }

  return localized
}

export function localizeSourceLensDiagnosticMarkers({
  context,
  lensUri,
  markers
}: {
  context: SourceLensLanguageContext
  lensUri: string
  markers: SourceEditorDiagnosticMarker[]
}): SourceEditorDiagnosticMarker[] {
  return markers.flatMap((marker) => {
    if (marker.uri !== context.document.uri) {
      return []
    }

    const sourceSelection = context.toLocalSelection(marker.sourceSelection)
    if (!sourceSelection) {
      return []
    }

    return [
      {
        ...marker,
        uri: lensUri,
        sourceSelection
      }
    ]
  })
}

function localizeSourceLensCompletionTextEdit({
  context,
  textEdit
}: {
  context: SourceLensLanguageContext
  textEdit: unknown
}): Record<string, unknown> | null {
  if (!isRecord(textEdit)) {
    return null
  }

  if (isLspRange(textEdit.range)) {
    const range = localizeSourceLensLspRange({ context, range: textEdit.range })
    return range ? { ...textEdit, range } : null
  }

  if (isLspRange(textEdit.insert) && isLspRange(textEdit.replace)) {
    const insert = localizeSourceLensLspRange({ context, range: textEdit.insert })
    const replace = localizeSourceLensLspRange({ context, range: textEdit.replace })
    return insert && replace ? { ...textEdit, insert, replace } : null
  }

  return textEdit
}

function localizeSourceLensLspRange({
  context,
  range
}: {
  context: SourceLensLanguageContext
  range: LspRange
}): LspRange | null {
  const sourceSelection = lspRangeToSourceSelection(context.document.text, range)
  const localSelection = context.toLocalSelection(sourceSelection)
  return localSelection
    ? sourceSelectionToLspRange(context.localText, localSelection)
    : null
}

function isLspRange(value: unknown): value is LspRange {
  return (
    isRecord(value) &&
    isRecord(value.start) &&
    isRecord(value.end) &&
    typeof value.start.line === 'number' &&
    typeof value.start.character === 'number' &&
    typeof value.end.line === 'number' &&
    typeof value.end.character === 'number'
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function normalizeSelection(
  text: string,
  selection: SourceEditorSelection
): SourceEditorSelection {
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
