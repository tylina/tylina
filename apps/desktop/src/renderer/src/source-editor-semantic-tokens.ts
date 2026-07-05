export const TINYMIST_SEMANTIC_TOKEN_TYPES = [
  'comment',
  'string',
  'keyword',
  'operator',
  'number',
  'function',
  'decorator',
  'type',
  'namespace',
  'bool',
  'punct',
  'escape',
  'link',
  'raw',
  'label',
  'ref',
  'heading',
  'marker',
  'term',
  'delim',
  'pol',
  'error',
  'text'
] as const

export const TINYMIST_SEMANTIC_TOKEN_MODIFIERS = [
  'strong',
  'emph',
  'math',
  'readonly',
  'static',
  'defaultLibrary'
] as const

export interface MonacoSemanticTokens {
  resultId?: string
  data: Uint32Array
}

export interface MonacoSemanticTokenEdit {
  start: number
  deleteCount: number
  data?: Uint32Array
}

export interface MonacoSemanticTokenEdits {
  resultId?: string
  edits: MonacoSemanticTokenEdit[]
}

export type MonacoSemanticTokensResponse = MonacoSemanticTokens | MonacoSemanticTokenEdits

export function createMonacoSemanticTokens(
  response: unknown
): MonacoSemanticTokensResponse | null {
  if (!isRecord(response)) {
    return null
  }

  if (Array.isArray(response.edits)) {
    const edits = createMonacoSemanticTokenEdits(response.edits)
    return edits
      ? {
          ...(typeof response.resultId === 'string' ? { resultId: response.resultId } : {}),
          edits
        }
      : null
  }

  if (!Array.isArray(response.data)) {
    return null
  }

  const data = response.data
  if (!data.every((token) => Number.isInteger(token) && token >= 0)) {
    return null
  }

  return {
    ...(typeof response.resultId === 'string' ? { resultId: response.resultId } : {}),
    data: Uint32Array.from(data)
  }
}

function createMonacoSemanticTokenEdits(edits: unknown[]): MonacoSemanticTokenEdit[] | null {
  const monacoEdits: MonacoSemanticTokenEdit[] = []
  for (const edit of edits) {
    if (!isRecord(edit)) {
      return null
    }

    if (
      typeof edit.start !== 'number' ||
      !Number.isInteger(edit.start) ||
      edit.start < 0 ||
      typeof edit.deleteCount !== 'number' ||
      !Number.isInteger(edit.deleteCount) ||
      edit.deleteCount < 0
    ) {
      return null
    }

    if (edit.data !== undefined) {
      if (
        !Array.isArray(edit.data) ||
        !edit.data.every((token) => Number.isInteger(token) && token >= 0)
      ) {
        return null
      }

      monacoEdits.push({
        start: edit.start,
        deleteCount: edit.deleteCount,
        data: Uint32Array.from(edit.data)
      })
      continue
    }

    monacoEdits.push({
      start: edit.start,
      deleteCount: edit.deleteCount
    })
  }

  return monacoEdits
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
