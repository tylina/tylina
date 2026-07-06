import {
  createMarkdownString,
  createMonacoCommand,
  createMonacoPositionFromLspPosition,
  createMonacoRangeFromLspRange,
  createMonacoTextEdits,
  isRecord,
  type MonacoCodeActionCommand,
  type MonacoCompletionRange,
  type MonacoMarkdownString,
  type MonacoPosition,
  type MonacoTextEdit
} from './monaco-source-editor-language-features'

const SOURCE_EDITOR_LSP_INLAY_HINT: unique symbol = Symbol('sourceEditorLspInlayHint')

export interface MonacoInlayHintKinds<Kind = unknown> {
  type: Kind
  parameter: Kind
}

export type MonacoInlayHintLabel<Resource = string> =
  | string
  | MonacoInlayHintLabelPart<Resource>[]

export interface MonacoInlayHintLabelPart<Resource = string> {
  label: string
  tooltip?: MonacoMarkdownString
  command?: MonacoCodeActionCommand
  location?: MonacoInlayHintLocation<Resource>
}

export interface MonacoInlayHintLocation<Resource = string> {
  uri: Resource
  range: MonacoCompletionRange
}

export interface MonacoInlayHint<Kind = unknown, Resource = string> {
  label: MonacoInlayHintLabel<Resource>
  position: MonacoPosition
  kind?: Kind
  tooltip?: MonacoMarkdownString
  textEdits?: MonacoTextEdit[]
  paddingLeft?: boolean
  paddingRight?: boolean
  [SOURCE_EDITOR_LSP_INLAY_HINT]?: unknown
}

export interface MonacoInlayHintList<Kind = unknown, Resource = string> {
  hints: MonacoInlayHint<Kind, Resource>[]
  dispose(): void
}

export interface MonacoInlayHintCacheKey {
  uri: string
  scope?: string
  range: MonacoCompletionRange
}

export interface MonacoInlayHintCache<Kind = unknown, Resource = string> {
  remember({
    key,
    list
  }: {
    key: MonacoInlayHintCacheKey
    list: MonacoInlayHintList<Kind, Resource>
  }): MonacoInlayHintList<Kind, Resource>
  restore(key: MonacoInlayHintCacheKey): MonacoInlayHintList<Kind, Resource> | null
  clear(): void
}

export function createMonacoInlayHints<Kind, Resource = string>({
  response,
  inlayHintKinds,
  createResource
}: {
  response: unknown
  inlayHintKinds: MonacoInlayHintKinds<Kind>
  createResource: (uri: string) => Resource
}): MonacoInlayHintList<Kind, Resource> {
  const hints = Array.isArray(response)
    ? response.flatMap((hint) => {
        const monacoHint = createMonacoInlayHint({
          hint,
          inlayHintKinds,
          createResource
        })
        return monacoHint ? [monacoHint] : []
      })
    : []

  return {
    hints,
    dispose() {}
  }
}

export function createMonacoInlayHintCache<
  Kind,
  Resource = string
>(): MonacoInlayHintCache<Kind, Resource> {
  let entry: {
    uri: string
    scope?: string
    hints: MonacoInlayHint<Kind, Resource>[]
  } | null = null

  return {
    remember({ key, list }) {
      entry = {
        uri: key.uri,
        scope: key.scope,
        hints: [...list.hints]
      }
      return list
    },
    restore(key) {
      if (!entry || entry.uri !== key.uri || entry.scope !== key.scope) {
        return null
      }

      return createMonacoInlayHintListFromHints(
        entry.hints.filter((hint) => isMonacoPositionInsideRange(hint.position, key.range))
      )
    },
    clear() {
      entry = null
    }
  }
}

export function getMonacoInlayHintLspItem(item: unknown): unknown | null {
  if (!isRecord(item) || !(SOURCE_EDITOR_LSP_INLAY_HINT in item)) {
    return null
  }

  return item[SOURCE_EDITOR_LSP_INLAY_HINT]
}

export function resolveMonacoInlayHint<Kind, Resource = string>({
  hint,
  response,
  inlayHintKinds,
  createResource
}: {
  hint: MonacoInlayHint<Kind, Resource>
  response: unknown
  inlayHintKinds: MonacoInlayHintKinds<Kind>
  createResource: (uri: string) => Resource
}): MonacoInlayHint<Kind, Resource> {
  const resolved = createMonacoInlayHints({
    response: [response],
    inlayHintKinds,
    createResource
  }).hints[0]
  if (!resolved) {
    return hint
  }

  hint.label = resolved.label
  hint.position = resolved.position
  if (resolved.kind !== undefined) {
    hint.kind = resolved.kind
  }
  if (resolved.tooltip !== undefined) {
    hint.tooltip = resolved.tooltip
  }
  if (resolved.textEdits !== undefined) {
    hint.textEdits = resolved.textEdits
  }
  if (resolved.paddingLeft !== undefined) {
    hint.paddingLeft = resolved.paddingLeft
  }
  if (resolved.paddingRight !== undefined) {
    hint.paddingRight = resolved.paddingRight
  }

  return hint
}

function createMonacoInlayHintListFromHints<Kind, Resource>(
  hints: MonacoInlayHint<Kind, Resource>[]
): MonacoInlayHintList<Kind, Resource> {
  return {
    hints,
    dispose() {}
  }
}

function isMonacoPositionInsideRange(
  position: MonacoPosition,
  range: MonacoCompletionRange
): boolean {
  if (position.lineNumber < range.startLineNumber || position.lineNumber > range.endLineNumber) {
    return false
  }
  if (position.lineNumber === range.startLineNumber && position.column < range.startColumn) {
    return false
  }
  if (position.lineNumber === range.endLineNumber && position.column > range.endColumn) {
    return false
  }
  return true
}

function createMonacoInlayHint<Kind, Resource>({
  hint,
  inlayHintKinds,
  createResource
}: {
  hint: unknown
  inlayHintKinds: MonacoInlayHintKinds<Kind>
  createResource: (uri: string) => Resource
}): MonacoInlayHint<Kind, Resource> | null {
  if (!isRecord(hint)) {
    return null
  }

  const position = createMonacoPositionFromLspPosition(hint.position)
  const label = createMonacoInlayHintLabel({
    label: hint.label,
    createResource
  })
  if (!position || !label) {
    return null
  }

  const monacoHint: MonacoInlayHint<Kind, Resource> = {
    position,
    label
  }
  const kind = createMonacoInlayHintKind(hint.kind, inlayHintKinds)
  if (kind !== null) {
    monacoHint.kind = kind
  }

  const tooltip = createMarkdownString(hint.tooltip)
  if (tooltip) {
    monacoHint.tooltip = tooltip
  }

  const textEdits = createMonacoTextEdits({ response: hint.textEdits })
  if (textEdits.length > 0) {
    monacoHint.textEdits = textEdits
  }

  if (typeof hint.paddingLeft === 'boolean') {
    monacoHint.paddingLeft = hint.paddingLeft
  }

  if (typeof hint.paddingRight === 'boolean') {
    monacoHint.paddingRight = hint.paddingRight
  }

  Object.defineProperty(monacoHint, SOURCE_EDITOR_LSP_INLAY_HINT, {
    value: hint
  })

  return monacoHint
}

function createMonacoInlayHintLabel<Resource>({
  label,
  createResource
}: {
  label: unknown
  createResource: (uri: string) => Resource
}): MonacoInlayHintLabel<Resource> | null {
  if (typeof label === 'string') {
    return label
  }

  if (!Array.isArray(label)) {
    return null
  }

  const parts = label.flatMap((part) => {
    const monacoPart = createMonacoInlayHintLabelPart({ part, createResource })
    return monacoPart ? [monacoPart] : []
  })
  return parts.length > 0 ? parts : null
}

function createMonacoInlayHintLabelPart<Resource>({
  part,
  createResource
}: {
  part: unknown
  createResource: (uri: string) => Resource
}): MonacoInlayHintLabelPart<Resource> | null {
  if (!isRecord(part) || typeof part.value !== 'string') {
    return null
  }

  const tooltip = createMarkdownString(part.tooltip)
  const command = createMonacoCommand(part.command)
  const location = createMonacoInlayHintLocation({
    location: part.location,
    createResource
  })

  return {
    label: part.value,
    ...(tooltip ? { tooltip } : {}),
    ...(command ? { command } : {}),
    ...(location ? { location } : {})
  }
}

function createMonacoInlayHintLocation<Resource>({
  location,
  createResource
}: {
  location: unknown
  createResource: (uri: string) => Resource
}): MonacoInlayHintLocation<Resource> | null {
  if (!isRecord(location) || typeof location.uri !== 'string') {
    return null
  }

  const range = createMonacoRangeFromLspRange(location.range)
  return range
    ? {
        uri: createResource(location.uri),
        range
      }
    : null
}

function createMonacoInlayHintKind<Kind>(
  kind: unknown,
  inlayHintKinds: MonacoInlayHintKinds<Kind>
): Kind | null {
  switch (kind) {
    case 1:
      return inlayHintKinds.type
    case 2:
      return inlayHintKinds.parameter
    default:
      return null
  }
}
