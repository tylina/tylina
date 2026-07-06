import {
  createSourceEditorDraftDocument,
  lspRangeToSourceSelection,
  lspPositionToSourceOffset,
  sourceOffsetToLspPosition,
  sourceSelectionToLspRange,
  type SourceEditorDocument,
  type SourceEditorSelection,
  type LspPosition,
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

export function localizeSourceLensSemanticTokensResponse({
  context,
  response
}: {
  context: SourceLensLanguageContext
  response: unknown
}): { data: number[] } | null {
  if (!isRecord(response) || !Array.isArray(response.data)) {
    return null
  }

  const data = response.data
  if (!data.every((token) => Number.isInteger(token) && token >= 0) || data.length % 5 !== 0) {
    return null
  }

  const localizedTokens: Array<{
    line: number
    start: number
    length: number
    tokenType: number
    tokenModifiers: number
  }> = []
  let line = 0
  let start = 0
  for (let index = 0; index < data.length; index += 5) {
    const deltaLine = data[index] as number
    const deltaStart = data[index + 1] as number
    const length = data[index + 2] as number
    const tokenType = data[index + 3] as number
    const tokenModifiers = data[index + 4] as number

    if (deltaLine > 0) {
      line += deltaLine
      start = deltaStart
    } else {
      start += deltaStart
    }

    if (length <= 0) {
      continue
    }

    const localSelection = context.toLocalSelection(
      lspRangeToSourceSelection(context.document.text, {
        start: { line, character: start },
        end: { line, character: start + length }
      })
    )
    if (!localSelection) {
      continue
    }

    const localRange = sourceSelectionToLspRange(context.localText, localSelection)
    if (localRange.start.line !== localRange.end.line) {
      continue
    }

    const localLength = localRange.end.character - localRange.start.character
    if (localLength <= 0) {
      continue
    }

    localizedTokens.push({
      line: localRange.start.line,
      start: localRange.start.character,
      length: localLength,
      tokenType,
      tokenModifiers
    })
  }

  return {
    data: encodeSemanticTokens(localizedTokens)
  }
}

export function localizeSourceLensInlayHintsResponse({
  context,
  response
}: {
  context: SourceLensLanguageContext
  response: unknown
}): unknown[] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.flatMap((hint) => {
    const localized = localizeSourceLensInlayHint({ context, hint })
    return localized ? [localized] : []
  })
}

export function localizeSourceLensDocumentHighlightsResponse({
  context,
  response
}: {
  context: SourceLensLanguageContext
  response: unknown
}): unknown[] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.flatMap((highlight) => {
    if (!isRecord(highlight) || !isLspRange(highlight.range)) {
      return []
    }

    const range = localizeSourceLensLspRange({
      context,
      range: highlight.range
    })
    return range ? [{ ...highlight, range }] : []
  })
}

export function localizeSourceLensDocumentLinksResponse({
  context,
  response
}: {
  context: SourceLensLanguageContext
  response: unknown
}): unknown[] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.flatMap((link) => {
    if (!isRecord(link) || !isLspRange(link.range)) {
      return []
    }

    const range = localizeSourceLensLspRange({
      context,
      range: link.range
    })
    return range ? [{ ...link, range }] : []
  })
}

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

export function localizeSourceLensDocumentColorsResponse({
  context,
  response
}: {
  context: SourceLensLanguageContext
  response: unknown
}): unknown[] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.flatMap((colorInfo) => {
    if (!isRecord(colorInfo) || !isLspRange(colorInfo.range)) {
      return []
    }

    const range = localizeSourceLensLspRange({
      context,
      range: colorInfo.range
    })
    return range ? [{ ...colorInfo, range }] : []
  })
}

export function localizeSourceLensColorPresentationsResponse({
  context,
  response
}: {
  context: SourceLensLanguageContext
  response: unknown
}): unknown[] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.flatMap((presentation) => {
    if (!isRecord(presentation)) {
      return []
    }

    const localized: Record<string, unknown> = { ...presentation }
    const textEdit = localizeSourceLensCompletionTextEdit({
      context,
      textEdit: presentation.textEdit
    })
    if (textEdit) {
      localized.textEdit = textEdit
    } else {
      delete localized.textEdit
    }

    const additionalTextEdits = Array.isArray(presentation.additionalTextEdits)
      ? presentation.additionalTextEdits.flatMap((edit) => {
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

    return [localized]
  })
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
    if (target.targetUri !== context.document.uri || !isLspRange(target.targetRange)) {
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
  if (!isRecord(location) || location.uri !== context.document.uri || !isLspRange(location.range)) {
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

export function localizeSourceLensTextEditsResponse({
  context,
  response
}: {
  context: SourceLensLanguageContext
  response: unknown
}): unknown[] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.flatMap((edit) => {
    const localizedEdit = localizeSourceLensCompletionTextEdit({
      context,
      textEdit: edit
    })
    return localizedEdit ? [localizedEdit] : []
  })
}

export function localizeSourceLensCodeActionsResponse({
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

  return response.flatMap((action) => {
    if (!isRecord(action)) {
      return []
    }

    const edit = localizeSourceLensWorkspaceEdit({
      context,
      lensUri,
      edit: action.edit
    })
    if (!edit) {
      return []
    }

    const localized: Record<string, unknown> = { ...action, edit }
    delete localized.command
    return [localized]
  })
}

export function localizeSourceLensSelectionRangesResponse({
  context,
  response
}: {
  context: SourceLensLanguageContext
  response: unknown
}): unknown[] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.map((selectionRange) =>
    localizeSourceLensSelectionRangeChain({ context, selectionRange })
  )
}

function localizeSourceLensInlayHint({
  context,
  hint
}: {
  context: SourceLensLanguageContext
  hint: unknown
}): Record<string, unknown> | null {
  if (!isRecord(hint) || !isLspPosition(hint.position)) {
    return null
  }

  const position = localizeSourceLensLspPosition({
    context,
    position: hint.position
  })
  if (!position) {
    return null
  }

  const localized: Record<string, unknown> = { ...hint, position }

  if (Array.isArray(hint.label)) {
    localized.label = hint.label.map((labelPart) =>
      localizeSourceLensInlayHintLabelPart({ context, labelPart })
    )
  }

  const textEdits = Array.isArray(hint.textEdits)
    ? hint.textEdits.flatMap((edit) => {
        const localizedEdit = localizeSourceLensCompletionTextEdit({
          context,
          textEdit: edit
        })
        return localizedEdit ? [localizedEdit] : []
      })
    : []
  if (textEdits.length > 0) {
    localized.textEdits = textEdits
  } else {
    delete localized.textEdits
  }

  return localized
}

function localizeSourceLensInlayHintLabelPart({
  context,
  labelPart
}: {
  context: SourceLensLanguageContext
  labelPart: unknown
}): unknown {
  if (!isRecord(labelPart)) {
    return labelPart
  }

  const localized = { ...labelPart }
  if (!isRecord(labelPart.location)) {
    return localized
  }

  const uri = labelPart.location.uri
  const range = labelPart.location.range
  if (uri !== context.document.uri || !isLspRange(range)) {
    delete localized.location
    return localized
  }

  const localizedRange = localizeSourceLensLspRange({ context, range })
  if (!localizedRange) {
    delete localized.location
    return localized
  }

  localized.location = {
    ...labelPart.location,
    range: localizedRange
  }
  return localized
}

function localizeSourceLensSelectionRangeChain({
  context,
  selectionRange
}: {
  context: SourceLensLanguageContext
  selectionRange: unknown
}): Record<string, unknown> | null {
  if (!isRecord(selectionRange) || !isLspRange(selectionRange.range)) {
    return null
  }

  const range = localizeSourceLensLspRange({ context, range: selectionRange.range })
  if (!range) {
    return null
  }

  const parent = localizeSourceLensSelectionRangeChain({
    context,
    selectionRange: selectionRange.parent
  })
  const localized: Record<string, unknown> = {
    ...selectionRange,
    range
  }
  if (parent) {
    localized.parent = parent
  } else {
    delete localized.parent
  }
  return localized
}

function localizeSourceLensWorkspaceEdit({
  context,
  lensUri,
  edit
}: {
  context: SourceLensLanguageContext
  lensUri: string
  edit: unknown
}): Record<string, unknown> | null {
  if (!isRecord(edit)) {
    return null
  }

  const changes = localizeSourceLensWorkspaceEditChanges({
    context,
    lensUri,
    changes: edit.changes
  })
  const documentChanges = localizeSourceLensWorkspaceEditDocumentChanges({
    context,
    lensUri,
    documentChanges: edit.documentChanges
  })
  if (!changes && documentChanges.length === 0) {
    return null
  }

  return {
    ...(changes ? { changes } : {}),
    ...(documentChanges.length > 0 ? { documentChanges } : {})
  }
}

function localizeSourceLensWorkspaceEditChanges({
  context,
  lensUri,
  changes
}: {
  context: SourceLensLanguageContext
  lensUri: string
  changes: unknown
}): Record<string, unknown[]> | null {
  if (!isRecord(changes) || !Array.isArray(changes[context.document.uri])) {
    return null
  }

  const textEdits = localizeSourceLensTextEditsResponse({
    context,
    response: changes[context.document.uri]
  })
  return textEdits.length > 0 ? { [lensUri]: textEdits } : null
}

function localizeSourceLensWorkspaceEditDocumentChanges({
  context,
  lensUri,
  documentChanges
}: {
  context: SourceLensLanguageContext
  lensUri: string
  documentChanges: unknown
}): unknown[] {
  if (!Array.isArray(documentChanges)) {
    return []
  }

  return documentChanges.flatMap((documentChange) => {
    if (!isRecord(documentChange) || !isRecord(documentChange.textDocument)) {
      return []
    }

    const uri = documentChange.textDocument.uri
    if (uri !== context.document.uri || !Array.isArray(documentChange.edits)) {
      return []
    }

    const edits = localizeSourceLensTextEditsResponse({
      context,
      response: documentChange.edits
    })
    if (edits.length === 0) {
      return []
    }

    return [
      {
        ...documentChange,
        textDocument: {
          ...documentChange.textDocument,
          uri: lensUri
        },
        edits
      }
    ]
  })
}

function encodeSemanticTokens(
  tokens: Array<{
    line: number
    start: number
    length: number
    tokenType: number
    tokenModifiers: number
  }>
): number[] {
  const encoded: number[] = []
  let previousLine = 0
  let previousStart = 0
  let hasPrevious = false
  for (const token of tokens) {
    const deltaLine = hasPrevious ? token.line - previousLine : token.line
    const deltaStart =
      hasPrevious && deltaLine === 0 ? token.start - previousStart : token.start
    encoded.push(deltaLine, deltaStart, token.length, token.tokenType, token.tokenModifiers)
    previousLine = token.line
    previousStart = token.start
    hasPrevious = true
  }

  return encoded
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

function localizeSourceLensLspPosition({
  context,
  position
}: {
  context: SourceLensLanguageContext
  position: LspPosition
}): LspPosition | null {
  const sourceOffset = lspPositionToSourceOffset(context.document.text, position)
  const localSelection = context.toLocalSelection({
    start: sourceOffset,
    end: sourceOffset
  })
  return localSelection
    ? sourceOffsetToLspPosition(context.localText, localSelection.start)
    : null
}

function isLspPosition(value: unknown): value is LspPosition {
  return (
    isRecord(value) &&
    typeof value.line === 'number' &&
    typeof value.character === 'number'
  )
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
