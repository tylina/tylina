import {
  isLspRange,
  isRecord,
  localizeSourceLensLspRange,
  localizeSourceLensWorkspaceEdit,
  type SourceLensLanguageContext
} from './language-context'
import {
  lspRangeToSourceSelection,
  sourceSelectionToLspRange,
  type LspRange
} from '../source-editor/model'
import { isSameMonacoSourceEditorUri } from '../source-editor/uri'

export function localizeSourceLensDefinitionResponse({
  context,
  lensUri,
  response
}: {
  context: SourceLensLanguageContext
  lensUri: string
  response: unknown
}): unknown[] {
  const targets = Array.isArray(response)
    ? response
    : isRecord(response)
      ? [response]
      : []
  return targets.flatMap((target) => {
    const localizedTarget = localizeSourceLensDefinitionTarget({
      context,
      lensUri,
      target
    })
    return localizedTarget ? [localizedTarget] : []
  })
}

export function localizeSourceLensReferenceLocationsResponse({
  context,
  lensUri,
  response
}: {
  context: SourceLensLanguageContext
  lensUri: string
  response: unknown
}): unknown[] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.flatMap((location) => {
    const localizedLocation = localizeSourceLensLocation({
      context,
      lensUri,
      location
    })
    return localizedLocation ? [localizedLocation] : []
  })
}

export function localizeSourceLensDocumentSymbolsResponse({
  context,
  response
}: {
  context: SourceLensLanguageContext
  response: unknown
}): unknown[] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.flatMap((symbol) =>
    localizeSourceLensDocumentSymbol({
      context,
      symbol
    })
  )
}

export function localizeSourceLensPrepareRenameResponse({
  context,
  response
}: {
  context: SourceLensLanguageContext
  response: unknown
}): unknown | null {
  if (isRecord(response) && isLspRange(response.range)) {
    const range = localizeSourceLensLspRange({
      context,
      range: response.range
    })
    return range ? { ...response, range } : null
  }

  if (isLspRange(response)) {
    return localizeSourceLensLspRange({
      context,
      range: response
    })
  }

  return null
}

export function createSourceLensRenameCommitWorkspaceEdit({
  context,
  edit
}: {
  context: SourceLensLanguageContext
  edit: unknown
}): Record<string, unknown> | null {
  const editsByUri = collectSourceLensRenameTextEdits(edit)
  if (!editsByUri) {
    return null
  }

  const currentDocumentEntries = [...editsByUri.entries()].filter(([uri]) =>
    isSameMonacoSourceEditorUri(uri, context.document.uri)
  )
  const currentDocumentEdits = currentDocumentEntries.flatMap(([, edits]) => edits)
  if (currentDocumentEdits.length === 0) {
    return null
  }
  const renamedDraftText = applySourceLensRenameTextEdits(
    context.document.text,
    currentDocumentEdits
  )
  if (renamedDraftText === null) {
    return null
  }

  for (const [uri] of currentDocumentEntries) {
    editsByUri.delete(uri)
  }
  editsByUri.set(context.document.uri, [{
    range: sourceSelectionToLspRange(context.originalDocument.text, {
      start: 0,
      end: context.originalDocument.text.length
    }),
    newText: renamedDraftText
  }])

  return {
    changes: Object.fromEntries(editsByUri)
  }
}

interface SourceLensRenameTextEdit {
  range: LspRange
  newText: string
}

function collectSourceLensRenameTextEdits(
  edit: unknown
): Map<string, SourceLensRenameTextEdit[]> | null {
  if (!isRecord(edit)) {
    return null
  }
  const editsByUri = new Map<string, SourceLensRenameTextEdit[]>()

  if (edit.changes !== undefined) {
    if (!isRecord(edit.changes)) {
      return null
    }
    for (const [uri, edits] of Object.entries(edit.changes)) {
      if (!appendSourceLensRenameTextEdits(editsByUri, uri, edits)) {
        return null
      }
    }
  }

  if (edit.documentChanges !== undefined) {
    if (!Array.isArray(edit.documentChanges)) {
      return null
    }
    for (const documentChange of edit.documentChanges) {
      if (
        !isRecord(documentChange) ||
        !isRecord(documentChange.textDocument) ||
        typeof documentChange.textDocument.uri !== 'string' ||
        !appendSourceLensRenameTextEdits(
          editsByUri,
          documentChange.textDocument.uri,
          documentChange.edits
        )
      ) {
        return null
      }
    }
  }

  return editsByUri.size > 0 ? editsByUri : null
}

function appendSourceLensRenameTextEdits(
  editsByUri: Map<string, SourceLensRenameTextEdit[]>,
  uri: string,
  edits: unknown
): boolean {
  if (!Array.isArray(edits)) {
    return false
  }
  const normalized = edits.flatMap((candidate) =>
    isRecord(candidate) && isLspRange(candidate.range) && typeof candidate.newText === 'string'
      ? [{ range: candidate.range, newText: candidate.newText }]
      : []
  )
  if (normalized.length !== edits.length) {
    return false
  }
  editsByUri.set(uri, [...(editsByUri.get(uri) ?? []), ...normalized])
  return true
}

function applySourceLensRenameTextEdits(
  source: string,
  edits: SourceLensRenameTextEdit[]
): string | null {
  const normalized = edits.map((edit) => ({
    ...lspRangeToSourceSelection(source, edit.range),
    newText: edit.newText
  })).sort((left, right) => left.start - right.start || left.end - right.end)

  for (let index = 1; index < normalized.length; index += 1) {
    if (normalized[index].start < normalized[index - 1].end) {
      return null
    }
  }

  return normalized.reduceRight(
    (text, edit) => text.slice(0, edit.start) + edit.newText + text.slice(edit.end),
    source
  )
}

function localizeSourceLensDefinitionTarget({
  context,
  lensUri,
  target
}: {
  context: SourceLensLanguageContext
  lensUri: string
  target: unknown
}): Record<string, unknown> | null {
  if (!isRecord(target)) {
    return null
  }

  if (typeof target.targetUri === 'string') {
    if (
      !isSameMonacoSourceEditorUri(target.targetUri, context.document.uri) ||
      !isLspRange(target.targetRange)
    ) {
      return null
    }

    const targetRange = localizeSourceLensLspRange({
      context,
      range: target.targetRange
    })
    if (!targetRange) {
      return null
    }

    const localized: Record<string, unknown> = {
      ...target,
      targetUri: lensUri,
      targetRange
    }
    localizeSourceLensOptionalTargetRange({
      context,
      source: target,
      target: localized,
      key: 'targetSelectionRange'
    })
    localizeSourceLensOptionalTargetRange({
      context,
      source: target,
      target: localized,
      key: 'originSelectionRange'
    })
    return localized
  }

  return localizeSourceLensLocation({ context, lensUri, location: target })
}

function localizeSourceLensDocumentSymbol({
  context,
  symbol
}: {
  context: SourceLensLanguageContext
  symbol: unknown
}): Record<string, unknown>[] {
  if (!isRecord(symbol)) {
    return []
  }

  const children = Array.isArray(symbol.children)
    ? symbol.children.flatMap((child) =>
        localizeSourceLensDocumentSymbol({
          context,
          symbol: child
        })
      )
    : []

  if (!isLspRange(symbol.range) || !isLspRange(symbol.selectionRange)) {
    return children
  }

  const range = localizeSourceLensLspRange({
    context,
    range: symbol.range
  })
  const selectionRange = localizeSourceLensLspRange({
    context,
    range: symbol.selectionRange
  })
  if (!range || !selectionRange) {
    return children
  }

  const localized: Record<string, unknown> = {
    ...symbol,
    range,
    selectionRange
  }
  if (children.length > 0) {
    localized.children = children
  } else {
    delete localized.children
  }
  return [localized]
}

function localizeSourceLensLocation({
  context,
  lensUri,
  location
}: {
  context: SourceLensLanguageContext
  lensUri: string
  location: unknown
}): Record<string, unknown> | null {
  if (
    !isRecord(location) ||
    typeof location.uri !== 'string' ||
    !isSameMonacoSourceEditorUri(location.uri, context.document.uri) ||
    !isLspRange(location.range)
  ) {
    return null
  }

  const range = localizeSourceLensLspRange({
    context,
    range: location.range
  })
  return range ? { ...location, uri: lensUri, range } : null
}

function localizeSourceLensOptionalTargetRange({
  context,
  source,
  target,
  key
}: {
  context: SourceLensLanguageContext
  source: Record<string, unknown>
  target: Record<string, unknown>
  key: string
}): void {
  const range = source[key]
  if (!isLspRange(range)) {
    delete target[key]
    return
  }

  const localizedRange = localizeSourceLensLspRange({ context, range })
  if (localizedRange) {
    target[key] = localizedRange
  } else {
    delete target[key]
  }
}
