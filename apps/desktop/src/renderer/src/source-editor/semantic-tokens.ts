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

const TINYMIST_BARE_TEXT_SEMANTIC_TOKEN_TYPE = TINYMIST_SEMANTIC_TOKEN_TYPES.indexOf('text')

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

export interface MonacoSemanticTokensOptions {
  source?: string
}

interface SemanticTokensTextModel {
  getValue(): string
  getVersionId(): number
  isDisposed(): boolean
}

export interface SemanticTokensModelSnapshot {
  source: string
  versionId: number
}

export function captureSemanticTokensModelSnapshot(
  model: SemanticTokensTextModel
): SemanticTokensModelSnapshot | null {
  if (model.isDisposed()) return null
  try {
    const versionId = model.getVersionId()
    const source = model.getValue()
    return model.isDisposed() || model.getVersionId() !== versionId
      ? null
      : { source, versionId }
  } catch {
    return null
  }
}

export function isSemanticTokensModelSnapshotCurrent(
  model: SemanticTokensTextModel,
  snapshot: SemanticTokensModelSnapshot
): boolean {
  if (model.isDisposed()) return false
  try {
    return model.getVersionId() === snapshot.versionId
  } catch {
    return false
  }
}

export function createMonacoSemanticTokens(
  response: unknown,
  options: MonacoSemanticTokensOptions = {}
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
  if (!data.every((token) => Number.isInteger(token) && token >= 0) || data.length % 5 !== 0) {
    return null
  }

  const validatedData =
    typeof options.source === 'string'
      ? filterTokensForSource(data, options.source)
      : { data, changed: false }

  return {
    ...(typeof response.resultId === 'string' && !validatedData.changed
      ? { resultId: response.resultId }
      : {}),
    data: Uint32Array.from(validatedData.data)
  }
}

export function applySemanticTokenDeltaResponse({
  previousData,
  response
}: {
  previousData: number[]
  response: unknown
}): { resultId?: string; data: number[] } | null {
  if (isRecord(response) && Array.isArray(response.data)) {
    const data = response.data
    return data.every((token) => Number.isInteger(token) && token >= 0) &&
      data.length % 5 === 0
      ? {
          ...(typeof response.resultId === 'string' ? { resultId: response.resultId } : {}),
          data: [...data]
        }
      : null
  }

  if (
    !previousData.every((token) => Number.isInteger(token) && token >= 0) ||
    previousData.length % 5 !== 0 ||
    !isRecord(response) ||
    !Array.isArray(response.edits)
  ) {
    return null
  }

  const data = [...previousData]
  for (const edit of response.edits) {
    if (!isRecord(edit)) {
      return null
    }
    if (
      typeof edit.start !== 'number' ||
      !Number.isInteger(edit.start) ||
      edit.start < 0 ||
      typeof edit.deleteCount !== 'number' ||
      !Number.isInteger(edit.deleteCount) ||
      edit.deleteCount < 0 ||
      edit.start > data.length ||
      edit.start + edit.deleteCount > data.length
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
      data.splice(edit.start, edit.deleteCount, ...edit.data)
    } else {
      data.splice(edit.start, edit.deleteCount)
    }
  }

  return data.length % 5 === 0
    ? {
        ...(typeof response.resultId === 'string' ? { resultId: response.resultId } : {}),
        data
      }
    : null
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

function filterTokensForSource(
  data: number[],
  source: string
): {
  data: number[]
  changed: boolean
} {
  const lineLengths = source.split(/\r\n|\r|\n/).map((line) => line.length)
  const filtered: number[] = []
  let changed = false
  let line = 0
  let start = 0
  let keptLine = 0
  let keptStart = 0
  let keptLength = 0
  let hasKept = false

  for (let index = 0; index < data.length; index += 5) {
    const deltaLine = data[index]
    const deltaStart = data[index + 1]
    const length = data[index + 2]
    const tokenType = data[index + 3]
    const tokenModifiers = data[index + 4]
    const isBareTextToken =
      tokenType === TINYMIST_BARE_TEXT_SEMANTIC_TOKEN_TYPE && tokenModifiers === 0

    if (deltaLine > 0) {
      line += deltaLine
      start = deltaStart
    } else {
      start += deltaStart
    }

    const lineLength = lineLengths[line]
    const overlapsKeptToken =
      hasKept && line === keptLine && start < keptStart + keptLength
    if (
      lineLength === undefined ||
      length <= 0 ||
      start + length > lineLength ||
      overlapsKeptToken ||
      isBareTextToken
    ) {
      changed = true
      continue
    }

    const encodedDeltaLine = hasKept ? line - keptLine : line
    const encodedDeltaStart =
      hasKept && encodedDeltaLine === 0 ? start - keptStart : start
    if (encodedDeltaLine !== deltaLine || encodedDeltaStart !== deltaStart) {
      changed = true
    }

    filtered.push(encodedDeltaLine, encodedDeltaStart, length, tokenType, tokenModifiers)
    keptLine = line
    keptStart = start
    keptLength = length
    hasKept = true
  }

  return {
    data: filtered,
    changed
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
