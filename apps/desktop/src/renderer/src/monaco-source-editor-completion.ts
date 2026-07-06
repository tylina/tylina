import {
  createMarkdownString,
  createMonacoCommand,
  createMonacoRangeFromLspRange,
  createMonacoTextEdits,
  isRecord,
  type MonacoCodeActionCommand,
  type MonacoCompletionRange,
  type MonacoMarkdownString,
  type MonacoTextEdit
} from './monaco-source-editor-language-features'

export type MonacoCompletionSuggestionRange =
  | MonacoCompletionRange
  | {
      insert: MonacoCompletionRange
      replace: MonacoCompletionRange
    }

export type MonacoCompletionSuggestionLabel =
  | string
  | {
      label: string
      detail?: string
      description?: string
    }

export interface MonacoCompletionItemKinds {
  class: number
  file: number
  function: number
  keyword: number
  method: number
  module: number
  property: number
  reference: number
  snippet: number
  text: number
  value: number
  variable: number
}

export interface MonacoCompletionItemInsertTextRules {
  insertAsSnippet: number
}

const SOURCE_EDITOR_LSP_COMPLETION_ITEM: unique symbol = Symbol(
  'sourceEditorLspCompletionItem'
)

export interface MonacoCompletionList {
  suggestions: MonacoCompletionSuggestion[]
  incomplete?: boolean
}

export interface MonacoCompletionSuggestion {
  label: MonacoCompletionSuggestionLabel
  kind: number
  insertText: string
  range: MonacoCompletionSuggestionRange
  detail?: string
  documentation?: MonacoMarkdownString
  sortText?: string
  filterText?: string
  insertTextRules?: number
  commitCharacters?: string[]
  additionalTextEdits?: MonacoTextEdit[]
  command?: MonacoCodeActionCommand
  [SOURCE_EDITOR_LSP_COMPLETION_ITEM]?: unknown
}

interface LspCompletionList {
  isIncomplete?: boolean
  items: LspCompletionItem[]
}

interface LspCompletionItem {
  label?: unknown
  kind?: unknown
  detail?: unknown
  documentation?: unknown
  insertText?: unknown
  sortText?: unknown
  filterText?: unknown
  insertTextFormat?: unknown
  commitCharacters?: unknown
  textEdit?: unknown
  additionalTextEdits?: unknown
  labelDetails?: unknown
  command?: unknown
}

export function createMonacoCompletionList({
  response,
  range,
  completionItemKinds,
  completionItemInsertTextRules
}: {
  response: unknown
  range: MonacoCompletionRange
  completionItemKinds: MonacoCompletionItemKinds
  completionItemInsertTextRules?: MonacoCompletionItemInsertTextRules
}): MonacoCompletionList {
  const lspList = parseLspCompletionList(response)
  const suggestions = lspList.items.flatMap((item) => {
    if (typeof item.label !== 'string') {
      return []
    }
    const textEdit = createMonacoCompletionTextEdit({ textEdit: item.textEdit })
    const additionalTextEdits = createMonacoTextEdits({
      response: item.additionalTextEdits
    })
    const command = createMonacoCommand(item.command)
    const commitCharacters = createMonacoCompletionCommitCharacters(item.commitCharacters)
    const insertText =
      textEdit?.text ?? (typeof item.insertText === 'string' ? item.insertText : item.label)
    const filterText = createMonacoCompletionFilterText({
      label: item.label,
      insertText,
      filterText: item.filterText
    })

    const suggestion: MonacoCompletionSuggestion = {
      label: createMonacoCompletionLabel({
        label: item.label,
        labelDetails: item.labelDetails
      }),
      kind: createMonacoCompletionItemKind(item.kind, completionItemKinds),
      insertText,
      range: textEdit?.range ?? range,
      ...(typeof item.detail === 'string' ? { detail: item.detail } : {}),
      ...(typeof item.sortText === 'string' ? { sortText: item.sortText } : {}),
      ...(filterText !== undefined ? { filterText } : {}),
      ...(item.insertTextFormat === 2 && completionItemInsertTextRules
        ? { insertTextRules: completionItemInsertTextRules.insertAsSnippet }
        : {}),
      ...(commitCharacters.length > 0 ? { commitCharacters } : {}),
      ...(additionalTextEdits.length > 0 ? { additionalTextEdits } : {}),
      ...(command ? { command } : {}),
      ...createOptionalDocumentation(item.documentation)
    }
    Object.defineProperty(suggestion, SOURCE_EDITOR_LSP_COMPLETION_ITEM, {
      value: item
    })

    return [suggestion]
  })

  return {
    suggestions,
    ...(lspList.isIncomplete ? { incomplete: true } : {})
  }
}

export function getMonacoCompletionLspItem(item: unknown): unknown | null {
  if (!isRecord(item) || !(SOURCE_EDITOR_LSP_COMPLETION_ITEM in item)) {
    return null
  }

  return item[SOURCE_EDITOR_LSP_COMPLETION_ITEM]
}

export function resolveMonacoCompletionSuggestion({
  suggestion,
  response,
  completionItemKinds,
  completionItemInsertTextRules
}: {
  suggestion: MonacoCompletionSuggestion
  response: unknown
  completionItemKinds: MonacoCompletionItemKinds
  completionItemInsertTextRules?: MonacoCompletionItemInsertTextRules
}): MonacoCompletionSuggestion {
  const resolved = createMonacoCompletionList({
    response: [response],
    range: createMonacoCompletionFallbackRange(suggestion.range),
    completionItemKinds,
    completionItemInsertTextRules
  }).suggestions[0]
  if (!resolved) {
    return suggestion
  }

  if (resolved.detail !== undefined) {
    suggestion.detail = resolved.detail
  }
  if (resolved.documentation !== undefined) {
    suggestion.documentation = resolved.documentation
  }
  if (resolved.commitCharacters !== undefined) {
    suggestion.commitCharacters = resolved.commitCharacters
  }
  if (resolved.additionalTextEdits !== undefined) {
    suggestion.additionalTextEdits = resolved.additionalTextEdits
  }
  if (resolved.command !== undefined) {
    suggestion.command = resolved.command
  }

  return suggestion
}

function createMonacoCompletionFallbackRange(
  range: MonacoCompletionSuggestionRange
): MonacoCompletionRange {
  if ('insert' in range) {
    return range.insert
  }

  return range
}

function createMonacoCompletionCommitCharacters(commitCharacters: unknown): string[] {
  if (!Array.isArray(commitCharacters)) {
    return []
  }

  return commitCharacters.filter(
    (commitCharacter): commitCharacter is string =>
      typeof commitCharacter === 'string' && commitCharacter.length > 0
  )
}

function createMonacoCompletionFilterText({
  label,
  insertText,
  filterText
}: {
  label: string
  insertText: string
  filterText: unknown
}): string | undefined {
  if (typeof filterText !== 'string') {
    return undefined
  }

  if (filterText.length === 0) {
    return filterText
  }

  const normalizedFilter = filterText.toLocaleLowerCase()
  const candidates = [label, insertText].map((value) => value.toLocaleLowerCase())
  if (
    candidates.some(
      (candidate) =>
        candidate.includes(normalizedFilter) || normalizedFilter.includes(candidate)
    )
  ) {
    return filterText
  }

  const filterCanBroadenAsciiMatching = /[A-Za-z0-9_:-]/u.test(filterText)
  const candidateUsesAsciiMatching = candidates.some((candidate) =>
    /[A-Za-z0-9_:-]/u.test(candidate)
  )
  return filterCanBroadenAsciiMatching || !candidateUsesAsciiMatching ? filterText : undefined
}

function parseLspCompletionList(response: unknown): LspCompletionList {
  if (Array.isArray(response)) {
    return { items: response as LspCompletionItem[] }
  }

  if (isRecord(response) && Array.isArray(response.items)) {
    return {
      isIncomplete: response.isIncomplete === true,
      items: response.items as LspCompletionItem[]
    }
  }

  return { items: [] }
}

function createMonacoCompletionLabel({
  label,
  labelDetails
}: {
  label: string
  labelDetails: unknown
}): MonacoCompletionSuggestionLabel {
  if (!isRecord(labelDetails)) {
    return label
  }

  const detail = typeof labelDetails.detail === 'string' ? labelDetails.detail : undefined
  const description =
    typeof labelDetails.description === 'string' ? labelDetails.description : undefined
  if (detail === undefined && description === undefined) {
    return label
  }

  return {
    label,
    ...(detail !== undefined ? { detail } : {}),
    ...(description !== undefined ? { description } : {})
  }
}

function createMonacoCompletionTextEdit({
  textEdit
}: {
  textEdit: unknown
}): { range: MonacoCompletionSuggestionRange; text: string } | null {
  if (!isRecord(textEdit) || typeof textEdit.newText !== 'string') {
    return null
  }

  const range = createMonacoRangeFromLspRange(textEdit.range)
  if (range) {
    return { range, text: textEdit.newText }
  }

  const insert = createMonacoRangeFromLspRange(textEdit.insert)
  const replace = createMonacoRangeFromLspRange(textEdit.replace)
  return insert && replace
    ? {
        range: { insert, replace },
        text: textEdit.newText
      }
    : null
}

function createMonacoCompletionItemKind(
  lspKind: unknown,
  completionItemKinds: MonacoCompletionItemKinds
): number {
  switch (lspKind) {
    case 2:
      return completionItemKinds.method
    case 3:
    case 4:
      return completionItemKinds.function
    case 5:
    case 10:
      return completionItemKinds.property
    case 6:
      return completionItemKinds.variable
    case 7:
      return completionItemKinds.class
    case 9:
      return completionItemKinds.module
    case 12:
      return completionItemKinds.value
    case 14:
      return completionItemKinds.keyword
    case 15:
      return completionItemKinds.snippet
    case 17:
      return completionItemKinds.file
    case 18:
      return completionItemKinds.reference
    default:
      return completionItemKinds.text
  }
}

function createOptionalDocumentation(
  documentation: unknown
): { documentation: MonacoMarkdownString } | Record<string, never> {
  const markdown = createMarkdownString(documentation)
  return markdown ? { documentation: markdown } : {}
}
