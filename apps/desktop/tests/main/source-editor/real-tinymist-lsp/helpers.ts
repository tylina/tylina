import {
  createTinymistClientConfiguration,
  createTinymistWorkspaceConfigurationResponse
} from '@tylina/editor-host/tinymist-client-config'
import type {
  LspJsonRpcMessage,
  TinymistLspTransport
} from '@tylina/node-runtime/lsp-transport'

export interface SmokeDiagnostic {
  message: string
  severity?: number
  range?: unknown
}

export async function initializeSmokeLanguageServer({
  transport,
  rootPath,
  rootUri,
  initializationOptions
}: {
  transport: TinymistLspTransport
  rootPath: string
  rootUri: string
  initializationOptions?: Record<string, unknown>
}): Promise<unknown> {
  const result = await requestWithTimeout(
    transport.request('initialize', {
      processId: null,
      rootPath,
      rootUri,
      capabilities: {
        textDocument: {
          codeAction: {},
          completion: {},
          definition: {
            dynamicRegistration: false,
            linkSupport: true
          },
          documentSymbol: {
            dynamicRegistration: false,
            hierarchicalDocumentSymbolSupport: true,
            labelSupport: true,
            symbolKind: {
              valueSet: [
                1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17,
                18, 19, 20, 21, 22, 23, 24, 25, 26
              ]
            },
            tagSupport: {
              valueSet: [1]
            }
          },
          documentHighlight: {
            dynamicRegistration: false
          },
          documentLink: {
            dynamicRegistration: false,
            tooltipSupport: true
          },
          foldingRange: {
            dynamicRegistration: false,
            rangeLimit: 5000,
            lineFoldingOnly: false,
            foldingRangeKind: {
              valueSet: ['comment', 'imports', 'region']
            }
          },
          formatting: {
            dynamicRegistration: false
          },
          hover: {},
          publishDiagnostics: {},
          rangeFormatting: {
            dynamicRegistration: false
          },
          references: {
            dynamicRegistration: false
          },
          rename: {
            dynamicRegistration: false,
            prepareSupport: true
          },
          selectionRange: {
            dynamicRegistration: false
          },
          signatureHelp: {
            dynamicRegistration: false
          },
          semanticTokens: {
            dynamicRegistration: false,
            tokenTypes: [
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
            ],
            tokenModifiers: [
              'strong',
              'emph',
              'math',
              'readonly',
              'static',
              'defaultLibrary'
            ],
            formats: ['relative'],
            requests: {
              full: {
                delta: true
              },
              range: false
            },
            multilineTokenSupport: false,
            overlappingTokenSupport: false
          },
          synchronization: {}
        },
        workspace: {
          configuration: true,
          workspaceFolders: true
        }
      },
      initializationOptions: { ...createTinymistClientConfiguration(), ...initializationOptions },
      workspaceFolders: [{ uri: rootUri, name: 'tylina-real-tinymist-lsp' }]
    }),
    'initialize'
  )
  await transport.notify('initialized', {})
  return result
}

export function handleTinymistSmokeServerRequest(request: LspJsonRpcMessage): unknown {
  if (request.method === 'workspace/configuration') {
    return createTinymistWorkspaceConfigurationResponse(request.params)
  }

  return null
}

export async function requestWithTimeout<T>(request: Promise<T>, label: string): Promise<T> {
  let timeoutId: NodeJS.Timeout | null = null
  try {
    return await Promise.race([
      request,
      new Promise<never>((_resolve, reject) => {
        timeoutId = setTimeout(() => {
          reject(new Error(`Timed out waiting for real Tinymist LSP ${label}`))
        }, 30_000)
      })
    ])
  } finally {
    if (timeoutId) {
      clearTimeout(timeoutId)
    }
  }
}

export function waitForPublishedDiagnostics({
  transport,
  uri,
  predicate,
  label
}: {
  transport: TinymistLspTransport
  uri: string
  predicate: (diagnostics: SmokeDiagnostic[]) => boolean
  label: string
}): Promise<SmokeDiagnostic[]> {
  return new Promise((resolve, reject) => {
    let lastDiagnostics: SmokeDiagnostic[] | null = null
    let unsubscribe = (): void => {}
    const timeoutId = setTimeout(() => {
      unsubscribe()
      reject(
        new Error(
          `Timed out waiting for real Tinymist LSP ${label}; last diagnostics: ${JSON.stringify(
            lastDiagnostics
          )}`
        )
      )
    }, 30_000)
    unsubscribe = transport.onNotification((notification) => {
      if (notification.method !== 'textDocument/publishDiagnostics') {
        return
      }
      const params = notification.params as { uri?: unknown; diagnostics?: unknown }
      if (params.uri !== uri || !Array.isArray(params.diagnostics)) {
        return
      }

      lastDiagnostics = params.diagnostics as SmokeDiagnostic[]
      if (!predicate(lastDiagnostics)) {
        return
      }

      clearTimeout(timeoutId)
      unsubscribe()
      resolve(lastDiagnostics)
    })
  })
}

export function extractCompletionLabels(response: unknown): string[] {
  const items = Array.isArray(response)
    ? response
    : Array.isArray((response as { items?: unknown })?.items)
      ? (response as { items: unknown[] }).items
      : []

  return items
    .map((item) => (item as { label?: unknown }).label)
    .filter((label): label is string => typeof label === 'string')
}

export function extractHoverText(response: unknown): string {
  const contents = (response as { contents?: unknown })?.contents
  if (typeof contents === 'string') {
    return contents
  }
  if (Array.isArray(contents)) {
    return contents.map(extractMarkedStringText).join('\n')
  }
  if (contents && typeof contents === 'object' && 'value' in contents) {
    return String((contents as { value: unknown }).value)
  }
  return ''
}

export function extractSignatureLabels(response: unknown): string[] {
  if (typeof response !== 'object' || response === null) {
    return []
  }

  const signatures = (response as { signatures?: unknown }).signatures
  if (!Array.isArray(signatures)) {
    return []
  }

  return signatures.flatMap((signature) => {
    if (typeof signature !== 'object' || signature === null) {
      return []
    }

    const label = (signature as { label?: unknown }).label
    return typeof label === 'string' ? [label] : []
  })
}

export function extractDocumentHighlightRanges(response: unknown): string[] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.flatMap((highlight) => {
    if (
      typeof highlight !== 'object' ||
      highlight === null ||
      typeof (highlight as { range?: unknown }).range !== 'object' ||
      (highlight as { range?: unknown }).range === null
    ) {
      return []
    }

    const range = (highlight as { range: { start?: unknown; end?: unknown } }).range
    if (
      typeof range.start !== 'object' ||
      range.start === null ||
      typeof range.end !== 'object' ||
      range.end === null
    ) {
      return []
    }

    const start = range.start as { line?: unknown; character?: unknown }
    const end = range.end as { line?: unknown; character?: unknown }
    return typeof start.line === 'number' &&
      typeof start.character === 'number' &&
      typeof end.line === 'number' &&
      typeof end.character === 'number'
      ? [`${start.line}:${start.character}-${end.line}:${end.character}`]
      : []
  })
}

export function extractDocumentLinkTargets(response: unknown): string[] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.flatMap((link) => {
    if (typeof link !== 'object' || link === null) {
      return []
    }

    const target = (link as { target?: unknown }).target
    return typeof target === 'string' ? [target] : []
  })
}

export function extractFoldingRangeLinePairs(response: unknown): string[] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.flatMap((range) => {
    if (typeof range !== 'object' || range === null) {
      return []
    }

    const startLine = (range as { startLine?: unknown }).startLine
    const endLine = (range as { endLine?: unknown }).endLine
    return typeof startLine === 'number' && typeof endLine === 'number'
      ? [`${startLine}-${endLine}`]
      : []
  })
}

export function extractDocumentColorRanges(response: unknown): string[] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.flatMap((info) => {
    if (typeof info !== 'object' || info === null) {
      return []
    }

    const range = (info as { range?: unknown }).range
    if (typeof range !== 'object' || range === null) {
      return []
    }

    const start = (range as { start?: unknown }).start
    const end = (range as { end?: unknown }).end
    if (
      typeof start !== 'object' ||
      start === null ||
      typeof end !== 'object' ||
      end === null
    ) {
      return []
    }

    const startLine = (start as { line?: unknown }).line
    const startCharacter = (start as { character?: unknown }).character
    const endLine = (end as { line?: unknown }).line
    const endCharacter = (end as { character?: unknown }).character
    return typeof startLine === 'number' &&
      typeof startCharacter === 'number' &&
      typeof endLine === 'number' &&
      typeof endCharacter === 'number'
      ? [`${startLine}:${startCharacter}-${endLine}:${endCharacter}`]
      : []
  })
}

export function extractColorPresentationLabels(response: unknown): string[] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.flatMap((presentation) => {
    if (typeof presentation !== 'object' || presentation === null) {
      return []
    }

    const label = (presentation as { label?: unknown }).label
    return typeof label === 'string' ? [label] : []
  })
}

export function extractInlayHintLabels(response: unknown): string[] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.flatMap((hint) => {
    if (typeof hint !== 'object' || hint === null) {
      return []
    }

    const label = (hint as { label?: unknown }).label
    if (typeof label === 'string') {
      return [label]
    }

    if (!Array.isArray(label)) {
      return []
    }

    return label.flatMap((part) => {
      if (typeof part !== 'object' || part === null) {
        return []
      }

      const value = (part as { value?: unknown }).value
      return typeof value === 'string' ? [value] : []
    })
  })
}

export function extractSemanticTokenData(response: unknown): number[] {
  if (
    typeof response === 'object' &&
    response !== null &&
    Array.isArray((response as { data?: unknown }).data)
  ) {
    return (response as { data: unknown[] }).data.filter(
      (token): token is number => typeof token === 'number'
    )
  }

  return []
}

export function extractSemanticTokenResultId(response: unknown): string | undefined {
  if (typeof response === 'object' && response !== null) {
    const resultId = (response as { resultId?: unknown }).resultId
    return typeof resultId === 'string' ? resultId : undefined
  }

  return undefined
}

export function extractSemanticTokenDataOrEdits(response: unknown): unknown[] {
  const fullData = extractSemanticTokenData(response)
  if (fullData.length > 0) {
    return fullData
  }

  if (
    typeof response === 'object' &&
    response !== null &&
    Array.isArray((response as { edits?: unknown }).edits)
  ) {
    return (response as { edits: unknown[] }).edits
  }

  return []
}

export function extractDefinitionUris(response: unknown): string[] {
  const definitions =
    response === null || response === undefined ? [] : Array.isArray(response) ? response : [response]

  return definitions.flatMap((definition) => {
    if (typeof definition !== 'object' || definition === null) {
      return []
    }

    const targetUri = (definition as { targetUri?: unknown }).targetUri
    if (typeof targetUri === 'string') {
      return [targetUri]
    }

    const uri = (definition as { uri?: unknown }).uri
    return typeof uri === 'string' ? [uri] : []
  })
}

export function extractReferenceUris(response: unknown): string[] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.flatMap((reference) => {
    if (typeof reference !== 'object' || reference === null) {
      return []
    }

    const uri = (reference as { uri?: unknown }).uri
    return typeof uri === 'string' ? [uri] : []
  })
}

export function extractDocumentSymbolNames(response: unknown): string[] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.flatMap(extractDocumentSymbolName)
}

export function extractDocumentSymbolName(symbol: unknown): string[] {
  if (typeof symbol !== 'object' || symbol === null) {
    return []
  }

  const name = (symbol as { name?: unknown }).name
  const children = (symbol as { children?: unknown }).children
  return [
    ...(typeof name === 'string' ? [name] : []),
    ...(Array.isArray(children) ? children.flatMap(extractDocumentSymbolName) : [])
  ]
}

export function extractSelectionRangeDepths(response: unknown): number[] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.map(extractSelectionRangeDepth)
}

export function extractSelectionRangeDepth(range: unknown): number {
  let depth = 0
  let current = range
  while (typeof current === 'object' && current !== null && 'range' in current) {
    depth += 1
    current = (current as { parent?: unknown }).parent
  }
  return depth
}

export function extractPrepareRenamePlaceholder(response: unknown): string {
  if (typeof response !== 'object' || response === null) {
    return ''
  }

  const placeholder = (response as { placeholder?: unknown }).placeholder
  return typeof placeholder === 'string' ? placeholder : ''
}

export function extractWorkspaceEditNewTexts(response: unknown): string[] {
  if (typeof response !== 'object' || response === null) {
    return []
  }

  const edit = response as {
    changes?: unknown
    documentChanges?: unknown
  }
  const changedTexts =
    typeof edit.changes === 'object' && edit.changes !== null
      ? Object.values(edit.changes as Record<string, unknown>).flatMap(extractTextEditNewTexts)
      : []
  const documentChangedTexts = Array.isArray(edit.documentChanges)
    ? edit.documentChanges.flatMap((documentChange) => {
        if (typeof documentChange !== 'object' || documentChange === null) {
          return []
        }
        return extractTextEditNewTexts((documentChange as { edits?: unknown }).edits)
      })
    : []

  return [...changedTexts, ...documentChangedTexts]
}

export function extractTextEditNewTexts(edits: unknown): string[] {
  if (!Array.isArray(edits)) {
    return []
  }

  return edits.flatMap((edit) => {
    if (typeof edit !== 'object' || edit === null) {
      return []
    }

    const newText = (edit as { newText?: unknown }).newText
    return typeof newText === 'string' ? [newText] : []
  })
}

export function applyLspTextEdits(source: string, edits: unknown): string {
  if (!Array.isArray(edits)) {
    return source
  }

  return edits
    .flatMap((edit) => {
      if (typeof edit !== 'object' || edit === null) {
        return []
      }
      const textEdit = edit as { newText?: unknown; range?: unknown }
      const range = textEdit.range
      if (typeof textEdit.newText !== 'string' || typeof range !== 'object' || range === null) {
        return []
      }
      const typedRange = range as { start?: unknown; end?: unknown }
      const start = lspPositionToStringIndex(source, typedRange.start)
      const end = lspPositionToStringIndex(source, typedRange.end)
      return start <= end ? [{ start, end, newText: textEdit.newText }] : []
    })
    .sort((left, right) => right.start - left.start || right.end - left.end)
    .reduce(
      (currentSource, edit) =>
        currentSource.slice(0, edit.start) + edit.newText + currentSource.slice(edit.end),
      source
    )
}

function lspPositionToStringIndex(source: string, position: unknown): number {
  if (typeof position !== 'object' || position === null) {
    return source.length
  }

  const line = (position as { line?: unknown }).line
  const character = (position as { character?: unknown }).character
  if (
    typeof line !== 'number' ||
    typeof character !== 'number' ||
    !Number.isInteger(line) ||
    !Number.isInteger(character)
  ) {
    return source.length
  }

  let lineStart = 0
  for (let currentLine = 0; currentLine < line; currentLine += 1) {
    const nextLineBreak = source.indexOf('\n', lineStart)
    if (nextLineBreak === -1) {
      return source.length
    }
    lineStart = nextLineBreak + 1
  }

  const lineEnd = source.indexOf('\n', lineStart)
  return Math.min(lineStart + character, lineEnd === -1 ? source.length : lineEnd)
}

export function extractMarkedStringText(value: unknown): string {
  if (typeof value === 'string') {
    return value
  }
  if (value && typeof value === 'object' && 'value' in value) {
    return String((value as { value: unknown }).value)
  }
  return ''
}
