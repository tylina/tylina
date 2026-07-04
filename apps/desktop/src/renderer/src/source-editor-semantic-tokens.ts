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

export function createMonacoSemanticTokens(response: unknown): MonacoSemanticTokens | null {
  if (!isRecord(response) || !Array.isArray(response.data)) {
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
