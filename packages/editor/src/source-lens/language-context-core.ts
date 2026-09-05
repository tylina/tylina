import {
  createSourceEditorDraftDocument,
  type SourceEditorDocument,
  type SourceEditorSelection
} from '../source-editor/model'

export interface SourceLensLanguageContext {
  sessionId: number
  originalDocument: SourceEditorDocument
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
  replacementPrefix = '',
  replacementSuffix = '',
  selection,
  version,
  sessionId = 0
}: {
  document: SourceEditorDocument
  replaceRange: SourceEditorSelection
  value: string
  replacementPrefix?: string
  replacementSuffix?: string
  selection: SourceEditorSelection
  version: number
  sessionId?: number
}): SourceLensLanguageContext {
  const normalizedReplaceRange = normalizeSelection(document.text, replaceRange)
  const normalizedLocalSelection = normalizeSelection(value, selection)
  const replacementValue = `${replacementPrefix}${value}${replacementSuffix}`
  const sourceValueStart = normalizedReplaceRange.start + replacementPrefix.length
  const draft = createSourceEditorDraftDocument({
    document,
    replaceRange: normalizedReplaceRange,
    value: replacementValue,
    selection: {
      start: replacementPrefix.length + normalizedLocalSelection.start,
      end: replacementPrefix.length + normalizedLocalSelection.end
    },
    version
  })
  const sourceValueRange = {
    start: sourceValueStart,
    end: sourceValueStart + value.length
  }

  return {
    sessionId,
    originalDocument: document,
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
