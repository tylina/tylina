import {
  closeSourceEditorLanguageServiceDocument,
  createSourceEditorDiagnosticMarkers,
  createSourceEditorTextDocumentCodeActionParams,
  createSourceEditorTextDocumentCompletionParams,
  createSourceEditorTextDocumentColorPresentationParams,
  createSourceEditorTextDocumentDocumentColorParams,
  createSourceEditorTextDocumentDocumentLinkParams,
  createSourceEditorTextDocumentDocumentSymbolParams,
  createSourceEditorTextDocumentFoldingRangeParams,
  createSourceEditorTextDocumentFormattingParams,
  createSourceEditorTextDocumentInlayHintParams,
  createSourceEditorTextDocumentPositionParams,
  createSourceEditorTextDocumentRangeFormattingParams,
  createSourceEditorTextDocumentReferencesParams,
  createSourceEditorTextDocumentRenameParams,
  createSourceEditorTextDocumentSelectionRangeParams,
  createSourceEditorTextDocumentSemanticTokensDeltaParams,
  createSourceEditorTextDocumentSemanticTokensParams,
  createSourceEditorWorkspaceExecuteCommandParams,
  filterSourceEditorDiagnosticsForSelection,
  publishSourceEditorLanguageServiceDiagnostics,
  syncSourceEditorLanguageServiceDocument,
  type SourceEditorCompletionContext,
  type SourceEditorDiagnosticMarker,
  type SourceEditorFileSystemChangeParams,
  type SourceEditorFormattingOptions,
  type SourceEditorLanguageServiceDiagnostic,
  type SourceEditorLanguageServiceNotification,
  type SourceEditorLanguageServiceState,
  type SourceEditorTextDocumentCodeActionParams,
  type SourceEditorColor,
  type SourceEditorTextDocumentCompletionParams,
  type SourceEditorTextDocumentColorPresentationParams,
  type SourceEditorTextDocumentDocumentColorParams,
  type SourceEditorTextDocumentDocumentLinkParams,
  type SourceEditorTextDocumentContentChange,
  type SourceEditorTextDocumentDocumentSymbolParams,
  type SourceEditorTextDocumentFoldingRangeParams,
  type SourceEditorTextDocumentInlayHintParams,
  type SourceEditorTextDocumentFormattingParams,
  type SourceEditorTextDocumentPositionParams,
  type SourceEditorTextDocumentRangeFormattingParams,
  type SourceEditorTextDocumentReferencesParams,
  type SourceEditorTextDocumentRenameParams,
  type SourceEditorTextDocumentSelectionRangeParams,
  type SourceEditorTextDocumentSemanticTokensDeltaParams,
  type SourceEditorTextDocumentSemanticTokensParams,
  type SourceEditorWorkspaceExecuteCommandParams
} from './source-editor-language-service-bridge'
import type { SourceEditorDocument, SourceEditorSelection } from './source-editor-model'

export type SourceEditorLanguageServiceRequestMethod =
  | 'initialize'
  | 'codeAction/resolve'
  | 'completionItem/resolve'
  | 'inlayHint/resolve'
  | 'tinymist/fsChange'
  | 'workspace/executeCommand'
  | 'textDocument/codeAction'
  | 'textDocument/colorPresentation'
  | 'textDocument/completion'
  | 'textDocument/definition'
  | 'textDocument/documentColor'
  | 'textDocument/documentHighlight'
  | 'textDocument/documentLink'
  | 'textDocument/documentSymbol'
  | 'textDocument/foldingRange'
  | 'textDocument/formatting'
  | 'textDocument/hover'
  | 'textDocument/inlayHint'
  | 'textDocument/prepareRename'
  | 'textDocument/rangeFormatting'
  | 'textDocument/references'
  | 'textDocument/rename'
  | 'textDocument/selectionRange'
  | 'textDocument/semanticTokens/full'
  | 'textDocument/semanticTokens/full/delta'
  | 'textDocument/signatureHelp'

export interface SourceEditorLanguageServiceTransport {
  notify(
    method: SourceEditorLanguageServiceNotification['method'] | 'initialized',
    params: SourceEditorLanguageServiceNotification['params'] | Record<string, never>
  ): void | Promise<void>
  request?(
    method: SourceEditorLanguageServiceRequestMethod,
    params:
      | SourceEditorTextDocumentCodeActionParams
      | SourceEditorTextDocumentCompletionParams
      | SourceEditorTextDocumentColorPresentationParams
      | SourceEditorTextDocumentDocumentColorParams
      | SourceEditorTextDocumentDocumentLinkParams
      | SourceEditorTextDocumentDocumentSymbolParams
      | SourceEditorTextDocumentFoldingRangeParams
      | SourceEditorTextDocumentInlayHintParams
      | SourceEditorTextDocumentFormattingParams
      | SourceEditorTextDocumentPositionParams
      | SourceEditorTextDocumentRangeFormattingParams
      | SourceEditorTextDocumentReferencesParams
      | SourceEditorTextDocumentRenameParams
      | SourceEditorTextDocumentSelectionRangeParams
      | SourceEditorTextDocumentSemanticTokensDeltaParams
      | SourceEditorTextDocumentSemanticTokensParams
      | SourceEditorFileSystemChangeParams
      | SourceEditorWorkspaceExecuteCommandParams
      | unknown
  ): Promise<unknown>
}

export interface SourceEditorLanguageServiceClient {
  getState(): SourceEditorLanguageServiceState
  resetState(): void
  syncDocument({
    document,
    contentChanges
  }: {
    document: SourceEditorDocument
    contentChanges?: SourceEditorTextDocumentContentChange[]
  }): Promise<SourceEditorLanguageServiceNotification[]>
  closeDocument({
    document
  }: {
    document: Pick<SourceEditorDocument, 'uri'>
  }): Promise<SourceEditorLanguageServiceNotification[]>
  requestCompletion<TResponse = unknown>({
    document,
    offset,
    context
  }: {
    document: SourceEditorDocument
    offset: number
    context?: SourceEditorCompletionContext
  }): Promise<TResponse>
  requestCompletionItemResolve<TResponse = unknown>({
    item
  }: {
    item: unknown
  }): Promise<TResponse>
  requestHover<TResponse = unknown>({
    document,
    offset
  }: {
    document: SourceEditorDocument
    offset: number
  }): Promise<TResponse>
  requestSignatureHelp<TResponse = unknown>({
    document,
    offset
  }: {
    document: SourceEditorDocument
    offset: number
  }): Promise<TResponse>
  requestDocumentHighlights<TResponse = unknown>({
    document,
    offset
  }: {
    document: SourceEditorDocument
    offset: number
  }): Promise<TResponse>
  requestDefinition<TResponse = unknown>({
    document,
    offset
  }: {
    document: SourceEditorDocument
    offset: number
  }): Promise<TResponse>
  requestReferences<TResponse = unknown>({
    document,
    offset,
    includeDeclaration
  }: {
    document: SourceEditorDocument
    offset: number
    includeDeclaration?: boolean
  }): Promise<TResponse>
  requestDocumentSymbols<TResponse = unknown>({
    document
  }: {
    document: Pick<SourceEditorDocument, 'uri'>
  }): Promise<TResponse>
  requestDocumentLinks<TResponse = unknown>({
    document
  }: {
    document: Pick<SourceEditorDocument, 'uri'>
  }): Promise<TResponse>
  requestDocumentColors<TResponse = unknown>({
    document
  }: {
    document: Pick<SourceEditorDocument, 'uri'>
  }): Promise<TResponse>
  requestColorPresentations<TResponse = unknown>({
    document,
    color,
    range
  }: {
    document: SourceEditorDocument
    color: SourceEditorColor
    range: SourceEditorSelection
  }): Promise<TResponse>
  requestInlayHints<TResponse = unknown>({
    document,
    range
  }: {
    document: SourceEditorDocument
    range: SourceEditorSelection
  }): Promise<TResponse>
  requestInlayHintResolve<TResponse = unknown>({
    hint
  }: {
    hint: unknown
  }): Promise<TResponse>
  requestFoldingRanges<TResponse = unknown>({
    document
  }: {
    document: Pick<SourceEditorDocument, 'uri'>
  }): Promise<TResponse>
  requestSelectionRanges<TResponse = unknown>({
    document,
    offsets
  }: {
    document: SourceEditorDocument
    offsets: number[]
  }): Promise<TResponse>
  requestPrepareRename<TResponse = unknown>({
    document,
    offset
  }: {
    document: SourceEditorDocument
    offset: number
  }): Promise<TResponse>
  requestRename<TResponse = unknown>({
    document,
    offset,
    newName
  }: {
    document: SourceEditorDocument
    offset: number
    newName: string
  }): Promise<TResponse>
  requestFormatting<TResponse = unknown>({
    document,
    options
  }: {
    document: Pick<SourceEditorDocument, 'uri'>
    options: SourceEditorFormattingOptions
  }): Promise<TResponse>
  requestRangeFormatting<TResponse = unknown>({
    document,
    range,
    options
  }: {
    document: SourceEditorDocument
    range: SourceEditorSelection
    options: SourceEditorFormattingOptions
  }): Promise<TResponse>
  requestCodeActions<TResponse = unknown>({
    document,
    range,
    only,
    triggerKind
  }: {
    document: SourceEditorDocument
    range: SourceEditorSelection
    only?: string[]
    triggerKind?: 1 | 2
  }): Promise<TResponse>
  requestCodeActionResolve<TResponse = unknown>({
    action
  }: {
    action: unknown
  }): Promise<TResponse>
  requestSemanticTokens<TResponse = unknown>({
    document
  }: {
    document: Pick<SourceEditorDocument, 'uri'>
  }): Promise<TResponse>
  requestSemanticTokensFullDelta<TResponse = unknown>({
    document,
    previousResultId
  }: {
    document: Pick<SourceEditorDocument, 'uri'>
    previousResultId: string
  }): Promise<TResponse>
  requestFileSystemChange<TResponse = unknown>({
    params
  }: {
    params: SourceEditorFileSystemChangeParams
  }): Promise<TResponse>
  executeCommand<TResponse = unknown>({
    command,
    args
  }: {
    command: string
    args?: unknown[]
  }): Promise<TResponse>
  publishDiagnostics({
    uri,
    diagnostics
  }: {
    uri: string
    diagnostics: SourceEditorLanguageServiceDiagnostic[]
  }): SourceEditorDiagnosticMarker[]
}

export function createSourceEditorLanguageServiceClient({
  transport,
  initialState = { openDocuments: {} }
}: {
  transport: SourceEditorLanguageServiceTransport
  initialState?: SourceEditorLanguageServiceState
}): SourceEditorLanguageServiceClient {
  let state = initialState
  let documentsByUri: Record<string, SourceEditorDocument> = {}

  return {
    getState() {
      return state
    },

    resetState() {
      state = { openDocuments: {} }
      documentsByUri = {}
    },

    async syncDocument({ document, contentChanges }) {
      const result = syncSourceEditorLanguageServiceDocument({
        state,
        document,
        contentChanges
      })
      state = result.state
      if (state.openDocuments[document.uri]) {
        documentsByUri = {
          ...documentsByUri,
          [document.uri]: document
        }
      }
      await forwardSourceEditorLanguageServiceNotifications({
        transport,
        notifications: result.notifications
      })
      return result.notifications
    },

    async closeDocument({ document }) {
      const result = closeSourceEditorLanguageServiceDocument({ state, document })
      state = result.state
      if (!state.openDocuments[document.uri]) {
        const { [document.uri]: _closedDocument, ...openDocuments } = documentsByUri
        documentsByUri = openDocuments
      }
      await forwardSourceEditorLanguageServiceNotifications({
        transport,
        notifications: result.notifications
      })
      return result.notifications
    },

    requestCompletion({ document, offset, context }) {
      return requestSourceEditorLanguageServiceCompletion({
        transport,
        method: 'textDocument/completion',
        document,
        offset,
        context
      })
    },

    requestCompletionItemResolve({ item }) {
      return requestSourceEditorLanguageServiceCompletionItemResolve({
        transport,
        method: 'completionItem/resolve',
        item
      })
    },

    requestHover({ document, offset }) {
      return requestSourceEditorLanguageService({
        transport,
        method: 'textDocument/hover',
        document,
        offset
      })
    },

    requestSignatureHelp({ document, offset }) {
      return requestSourceEditorLanguageService({
        transport,
        method: 'textDocument/signatureHelp',
        document,
        offset
      })
    },

    requestDocumentHighlights({ document, offset }) {
      return requestSourceEditorLanguageService({
        transport,
        method: 'textDocument/documentHighlight',
        document,
        offset
      })
    },

    requestDefinition({ document, offset }) {
      return requestSourceEditorLanguageService({
        transport,
        method: 'textDocument/definition',
        document,
        offset
      })
    },

    requestReferences({ document, offset, includeDeclaration }) {
      return requestSourceEditorLanguageServiceReferences({
        transport,
        method: 'textDocument/references',
        document,
        offset,
        includeDeclaration
      })
    },

    requestDocumentSymbols({ document }) {
      return requestSourceEditorLanguageServiceDocumentSymbols({
        transport,
        method: 'textDocument/documentSymbol',
        document
      })
    },

    requestDocumentLinks({ document }) {
      return requestSourceEditorLanguageServiceDocumentLinks({
        transport,
        method: 'textDocument/documentLink',
        document
      })
    },

    requestFoldingRanges({ document }) {
      return requestSourceEditorLanguageServiceFoldingRanges({
        transport,
        method: 'textDocument/foldingRange',
        document
      })
    },

    requestDocumentColors({ document }) {
      return requestSourceEditorLanguageServiceDocumentColors({
        transport,
        method: 'textDocument/documentColor',
        document
      })
    },

    requestColorPresentations({ document, color, range }) {
      return requestSourceEditorLanguageServiceColorPresentations({
        transport,
        method: 'textDocument/colorPresentation',
        document,
        color,
        range
      })
    },

    requestInlayHints({ document, range }) {
      return requestSourceEditorLanguageServiceInlayHints({
        transport,
        method: 'textDocument/inlayHint',
        document,
        range
      })
    },

    requestInlayHintResolve({ hint }) {
      return requestSourceEditorLanguageServiceInlayHintResolve({
        transport,
        method: 'inlayHint/resolve',
        hint
      })
    },

    requestSelectionRanges({ document, offsets }) {
      return requestSourceEditorLanguageServiceSelectionRanges({
        transport,
        method: 'textDocument/selectionRange',
        document,
        offsets
      })
    },

    requestPrepareRename({ document, offset }) {
      return requestSourceEditorLanguageService({
        transport,
        method: 'textDocument/prepareRename',
        document,
        offset
      })
    },

    requestRename({ document, offset, newName }) {
      return requestSourceEditorLanguageServiceRename({
        transport,
        method: 'textDocument/rename',
        document,
        offset,
        newName
      })
    },

    requestFormatting({ document, options }) {
      return requestSourceEditorLanguageServiceFormatting({
        transport,
        method: 'textDocument/formatting',
        document,
        options
      })
    },

    requestRangeFormatting({ document, range, options }) {
      return requestSourceEditorLanguageServiceRangeFormatting({
        transport,
        method: 'textDocument/rangeFormatting',
        document,
        range,
        options
      })
    },

    requestCodeActions({ document, range, only, triggerKind }) {
      return requestSourceEditorLanguageServiceCodeActions({
        transport,
        method: 'textDocument/codeAction',
        document,
        range,
        diagnostics: filterSourceEditorDiagnosticsForSelection({
          document,
          diagnostics: state.diagnostics?.[document.uri] ?? [],
          selection: range
        }),
        only,
        triggerKind
      })
    },

    requestCodeActionResolve({ action }) {
      return requestSourceEditorLanguageServiceCodeActionResolve({
        transport,
        method: 'codeAction/resolve',
        action
      })
    },

    requestSemanticTokens({ document }) {
      return requestSourceEditorLanguageServiceSemanticTokens({
        transport,
        method: 'textDocument/semanticTokens/full',
        document
      })
    },

    requestSemanticTokensFullDelta({ document, previousResultId }) {
      return requestSourceEditorLanguageServiceSemanticTokensDelta({
        transport,
        method: 'textDocument/semanticTokens/full/delta',
        document,
        previousResultId
      })
    },

    requestFileSystemChange({ params }) {
      return requestSourceEditorLanguageServiceFileSystemChange({
        transport,
        method: 'tinymist/fsChange',
        params
      })
    },

    executeCommand({ command, args }) {
      return requestSourceEditorLanguageServiceExecuteCommand({
        transport,
        method: 'workspace/executeCommand',
        command,
        args
      })
    },

    publishDiagnostics({ uri, diagnostics }) {
      state = publishSourceEditorLanguageServiceDiagnostics({
        state,
        uri,
        diagnostics
      })

      const document = documentsByUri[uri]
      return document ? createSourceEditorDiagnosticMarkers({ document, diagnostics }) : []
    }
  }
}

async function requestSourceEditorLanguageServiceExecuteCommand<TResponse>({
  transport,
  method,
  command,
  args
}: {
  transport: SourceEditorLanguageServiceTransport
  method: 'workspace/executeCommand'
  command: string
  args?: unknown[]
}): Promise<TResponse> {
  if (!transport.request) {
    throw new Error(
      `Source editor language service transport does not support request/response: ${method}`
    )
  }

  const response = await transport.request(
    method,
    createSourceEditorWorkspaceExecuteCommandParams({ command, args })
  )
  return response as TResponse
}

async function requestSourceEditorLanguageServiceFileSystemChange<TResponse>({
  transport,
  method,
  params
}: {
  transport: SourceEditorLanguageServiceTransport
  method: 'tinymist/fsChange'
  params: SourceEditorFileSystemChangeParams
}): Promise<TResponse> {
  if (!transport.request) {
    throw new Error(
      `Source editor language service transport does not support request/response: ${method}`
    )
  }

  const response = await transport.request(method, params)
  return response as TResponse
}

export async function forwardSourceEditorLanguageServiceNotifications({
  transport,
  notifications
}: {
  transport: SourceEditorLanguageServiceTransport
  notifications: SourceEditorLanguageServiceNotification[]
}): Promise<void> {
  for (const notification of notifications) {
    await transport.notify(notification.method, notification.params)
  }
}

async function requestSourceEditorLanguageServiceCompletion<TResponse>({
  transport,
  method,
  document,
  offset,
  context
}: {
  transport: SourceEditorLanguageServiceTransport
  method: 'textDocument/completion'
  document: SourceEditorDocument
  offset: number
  context?: SourceEditorCompletionContext
}): Promise<TResponse> {
  if (!transport.request) {
    throw new Error(
      `Source editor language service transport does not support request/response: ${method}`
    )
  }

  const response = await transport.request(
    method,
    createSourceEditorTextDocumentCompletionParams({ document, offset, context })
  )
  return response as TResponse
}

async function requestSourceEditorLanguageServiceCompletionItemResolve<TResponse>({
  transport,
  method,
  item
}: {
  transport: SourceEditorLanguageServiceTransport
  method: 'completionItem/resolve'
  item: unknown
}): Promise<TResponse> {
  if (!transport.request) {
    throw new Error(
      `Source editor language service transport does not support request/response: ${method}`
    )
  }

  const response = await transport.request(method, item)
  return response as TResponse
}

async function requestSourceEditorLanguageServiceCodeActions<TResponse>({
  transport,
  method,
  document,
  range,
  diagnostics,
  only,
  triggerKind
}: {
  transport: SourceEditorLanguageServiceTransport
  method: 'textDocument/codeAction'
  document: SourceEditorDocument
  range: SourceEditorSelection
  diagnostics: SourceEditorLanguageServiceDiagnostic[]
  only?: string[]
  triggerKind?: 1 | 2
}): Promise<TResponse> {
  if (!transport.request) {
    throw new Error(
      `Source editor language service transport does not support request/response: ${method}`
    )
  }

  const response = await transport.request(
    method,
    createSourceEditorTextDocumentCodeActionParams({
      document,
      range,
      diagnostics,
      only,
      triggerKind
    })
  )
  return response as TResponse
}

async function requestSourceEditorLanguageServiceCodeActionResolve<TResponse>({
  transport,
  method,
  action
}: {
  transport: SourceEditorLanguageServiceTransport
  method: 'codeAction/resolve'
  action: unknown
}): Promise<TResponse> {
  if (!transport.request) {
    throw new Error(
      `Source editor language service transport does not support request/response: ${method}`
    )
  }

  const response = await transport.request(method, action)
  return response as TResponse
}

async function requestSourceEditorLanguageServiceDocumentSymbols<TResponse>({
  transport,
  method,
  document
}: {
  transport: SourceEditorLanguageServiceTransport
  method: 'textDocument/documentSymbol'
  document: Pick<SourceEditorDocument, 'uri'>
}): Promise<TResponse> {
  if (!transport.request) {
    throw new Error(
      `Source editor language service transport does not support request/response: ${method}`
    )
  }

  const response = await transport.request(
    method,
    createSourceEditorTextDocumentDocumentSymbolParams({ document })
  )
  return response as TResponse
}

async function requestSourceEditorLanguageServiceDocumentLinks<TResponse>({
  transport,
  method,
  document
}: {
  transport: SourceEditorLanguageServiceTransport
  method: 'textDocument/documentLink'
  document: Pick<SourceEditorDocument, 'uri'>
}): Promise<TResponse> {
  if (!transport.request) {
    throw new Error(
      `Source editor language service transport does not support request/response: ${method}`
    )
  }

  const response = await transport.request(
    method,
    createSourceEditorTextDocumentDocumentLinkParams({ document })
  )
  return response as TResponse
}

async function requestSourceEditorLanguageServiceFoldingRanges<TResponse>({
  transport,
  method,
  document
}: {
  transport: SourceEditorLanguageServiceTransport
  method: 'textDocument/foldingRange'
  document: Pick<SourceEditorDocument, 'uri'>
}): Promise<TResponse> {
  if (!transport.request) {
    throw new Error(
      `Source editor language service transport does not support request/response: ${method}`
    )
  }

  const response = await transport.request(
    method,
    createSourceEditorTextDocumentFoldingRangeParams({ document })
  )
  return response as TResponse
}

async function requestSourceEditorLanguageServiceDocumentColors<TResponse>({
  transport,
  method,
  document
}: {
  transport: SourceEditorLanguageServiceTransport
  method: 'textDocument/documentColor'
  document: Pick<SourceEditorDocument, 'uri'>
}): Promise<TResponse> {
  if (!transport.request) {
    throw new Error(
      `Source editor language service transport does not support request/response: ${method}`
    )
  }

  const response = await transport.request(
    method,
    createSourceEditorTextDocumentDocumentColorParams({ document })
  )
  return response as TResponse
}

async function requestSourceEditorLanguageServiceColorPresentations<TResponse>({
  transport,
  method,
  document,
  color,
  range
}: {
  transport: SourceEditorLanguageServiceTransport
  method: 'textDocument/colorPresentation'
  document: SourceEditorDocument
  color: SourceEditorColor
  range: SourceEditorSelection
}): Promise<TResponse> {
  if (!transport.request) {
    throw new Error(
      `Source editor language service transport does not support request/response: ${method}`
    )
  }

  const response = await transport.request(
    method,
    createSourceEditorTextDocumentColorPresentationParams({ document, color, range })
  )
  return response as TResponse
}

async function requestSourceEditorLanguageServiceInlayHints<TResponse>({
  transport,
  method,
  document,
  range
}: {
  transport: SourceEditorLanguageServiceTransport
  method: 'textDocument/inlayHint'
  document: SourceEditorDocument
  range: SourceEditorSelection
}): Promise<TResponse> {
  if (!transport.request) {
    throw new Error(
      `Source editor language service transport does not support request/response: ${method}`
    )
  }

  const response = await transport.request(
    method,
    createSourceEditorTextDocumentInlayHintParams({ document, range })
  )
  return response as TResponse
}

async function requestSourceEditorLanguageServiceInlayHintResolve<TResponse>({
  transport,
  method,
  hint
}: {
  transport: SourceEditorLanguageServiceTransport
  method: 'inlayHint/resolve'
  hint: unknown
}): Promise<TResponse> {
  if (!transport.request) {
    throw new Error(
      `Source editor language service transport does not support request/response: ${method}`
    )
  }

  const response = await transport.request(method, hint)
  return response as TResponse
}

async function requestSourceEditorLanguageServiceReferences<TResponse>({
  transport,
  method,
  document,
  offset,
  includeDeclaration
}: {
  transport: SourceEditorLanguageServiceTransport
  method: 'textDocument/references'
  document: SourceEditorDocument
  offset: number
  includeDeclaration?: boolean
}): Promise<TResponse> {
  if (!transport.request) {
    throw new Error(
      `Source editor language service transport does not support request/response: ${method}`
    )
  }

  const response = await transport.request(
    method,
    createSourceEditorTextDocumentReferencesParams({ document, offset, includeDeclaration })
  )
  return response as TResponse
}

async function requestSourceEditorLanguageServiceSelectionRanges<TResponse>({
  transport,
  method,
  document,
  offsets
}: {
  transport: SourceEditorLanguageServiceTransport
  method: 'textDocument/selectionRange'
  document: SourceEditorDocument
  offsets: number[]
}): Promise<TResponse> {
  if (!transport.request) {
    throw new Error(
      `Source editor language service transport does not support request/response: ${method}`
    )
  }

  const response = await transport.request(
    method,
    createSourceEditorTextDocumentSelectionRangeParams({ document, offsets })
  )
  return response as TResponse
}

async function requestSourceEditorLanguageServiceSemanticTokens<TResponse>({
  transport,
  method,
  document
}: {
  transport: SourceEditorLanguageServiceTransport
  method: 'textDocument/semanticTokens/full'
  document: Pick<SourceEditorDocument, 'uri'>
}): Promise<TResponse> {
  if (!transport.request) {
    throw new Error(
      `Source editor language service transport does not support request/response: ${method}`
    )
  }

  const response = await transport.request(
    method,
    createSourceEditorTextDocumentSemanticTokensParams({ document })
  )
  return response as TResponse
}

async function requestSourceEditorLanguageServiceSemanticTokensDelta<TResponse>({
  transport,
  method,
  document,
  previousResultId
}: {
  transport: SourceEditorLanguageServiceTransport
  method: 'textDocument/semanticTokens/full/delta'
  document: Pick<SourceEditorDocument, 'uri'>
  previousResultId: string
}): Promise<TResponse> {
  if (!transport.request) {
    throw new Error(
      `Source editor language service transport does not support request/response: ${method}`
    )
  }

  const response = await transport.request(
    method,
    createSourceEditorTextDocumentSemanticTokensDeltaParams({ document, previousResultId })
  )
  return response as TResponse
}

async function requestSourceEditorLanguageServiceFormatting<TResponse>({
  transport,
  method,
  document,
  options
}: {
  transport: SourceEditorLanguageServiceTransport
  method: 'textDocument/formatting'
  document: Pick<SourceEditorDocument, 'uri'>
  options: SourceEditorFormattingOptions
}): Promise<TResponse> {
  if (!transport.request) {
    throw new Error(
      `Source editor language service transport does not support request/response: ${method}`
    )
  }

  const response = await transport.request(
    method,
    createSourceEditorTextDocumentFormattingParams({ document, options })
  )
  return response as TResponse
}

async function requestSourceEditorLanguageServiceRangeFormatting<TResponse>({
  transport,
  method,
  document,
  range,
  options
}: {
  transport: SourceEditorLanguageServiceTransport
  method: 'textDocument/rangeFormatting'
  document: SourceEditorDocument
  range: SourceEditorSelection
  options: SourceEditorFormattingOptions
}): Promise<TResponse> {
  if (!transport.request) {
    throw new Error(
      `Source editor language service transport does not support request/response: ${method}`
    )
  }

  const response = await transport.request(
    method,
    createSourceEditorTextDocumentRangeFormattingParams({ document, range, options })
  )
  return response as TResponse
}

async function requestSourceEditorLanguageServiceRename<TResponse>({
  transport,
  method,
  document,
  offset,
  newName
}: {
  transport: SourceEditorLanguageServiceTransport
  method: 'textDocument/rename'
  document: SourceEditorDocument
  offset: number
  newName: string
}): Promise<TResponse> {
  if (!transport.request) {
    throw new Error(
      `Source editor language service transport does not support request/response: ${method}`
    )
  }

  const response = await transport.request(
    method,
    createSourceEditorTextDocumentRenameParams({ document, offset, newName })
  )
  return response as TResponse
}

async function requestSourceEditorLanguageService<TResponse>({
  transport,
  method,
  document,
  offset
}: {
  transport: SourceEditorLanguageServiceTransport
  method: SourceEditorLanguageServiceRequestMethod
  document: SourceEditorDocument
  offset: number
}): Promise<TResponse> {
  if (!transport.request) {
    throw new Error(
      `Source editor language service transport does not support request/response: ${method}`
    )
  }

  const response = await transport.request(
    method,
    createSourceEditorTextDocumentPositionParams({ document, offset })
  )
  return response as TResponse
}
