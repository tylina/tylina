export interface MonacoCompletionRange {
  startLineNumber: number
  startColumn: number
  endLineNumber: number
  endColumn: number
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

export interface MonacoCompletionList {
  suggestions: MonacoCompletionSuggestion[]
  incomplete?: boolean
}

export interface MonacoCompletionSuggestion {
  label: string
  kind: number
  insertText: string
  range: MonacoCompletionRange
  detail?: string
  documentation?: MonacoMarkdownString
  sortText?: string
  filterText?: string
}

export interface MonacoHover {
  contents: MonacoMarkdownString[]
  range?: MonacoCompletionRange
}

export interface MonacoMarkdownString {
  value: string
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
}

export function createMonacoCompletionList({
  response,
  range,
  completionItemKinds
}: {
  response: unknown
  range: MonacoCompletionRange
  completionItemKinds: MonacoCompletionItemKinds
}): MonacoCompletionList {
  const lspList = parseLspCompletionList(response)
  const suggestions = lspList.items.flatMap((item) => {
    if (typeof item.label !== 'string') {
      return []
    }

    return [
      {
        label: item.label,
        kind: createMonacoCompletionItemKind(item.kind, completionItemKinds),
        insertText: typeof item.insertText === 'string' ? item.insertText : item.label,
        range,
        ...(typeof item.detail === 'string' ? { detail: item.detail } : {}),
        ...(typeof item.sortText === 'string' ? { sortText: item.sortText } : {}),
        ...(typeof item.filterText === 'string' ? { filterText: item.filterText } : {}),
        ...createOptionalDocumentation(item.documentation)
      }
    ]
  })

  return {
    suggestions,
    ...(lspList.isIncomplete ? { incomplete: true } : {})
  }
}

export function createMonacoHover({
  response,
  range
}: {
  response: unknown
  range: MonacoCompletionRange | undefined
}): MonacoHover | null {
  const contents = parseHoverContents(response)
  if (contents.length === 0) {
    return null
  }

  return {
    contents,
    ...(range ? { range } : {})
  }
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

function parseHoverContents(response: unknown): MonacoMarkdownString[] {
  if (!isRecord(response) || response.contents === undefined || response.contents === null) {
    return []
  }

  const rawContents = Array.isArray(response.contents)
    ? response.contents
    : [response.contents]

  return rawContents.flatMap((content) => {
    const markdown = createMarkdownString(content)
    return markdown ? [markdown] : []
  })
}

function createMarkdownString(value: unknown): MonacoMarkdownString | null {
  if (typeof value === 'string') {
    return value.length > 0 ? { value } : null
  }

  if (!isRecord(value)) {
    return null
  }

  if (typeof value.value === 'string') {
    if (typeof value.language === 'string' && value.language.length > 0) {
      return {
        value: `\`\`\`${value.language}\n${value.value}\n\`\`\``
      }
    }
    return value.value.length > 0 ? { value: value.value } : null
  }

  return null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
