import {
  closeSourceEditorLanguageServiceDocument,
  createSourceEditorDiagnosticMarkers,
  filterSourceEditorDiagnosticsForSelection,
  publishSourceEditorLanguageServiceDiagnostics,
  readSourceEditorLanguageServiceDiagnostics,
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
} from './bridge'
import { createMonacoSourceEditorUriKey } from '../uri'
import type { SourceEditorDocument, SourceEditorSelection } from '../model'
import {
  forwardSourceEditorLanguageServiceNotifications,
  requestSourceEditorLanguageService,
  requestSourceEditorLanguageServiceCodeActionResolve,
  requestSourceEditorLanguageServiceCodeActions,
  requestSourceEditorLanguageServiceColorPresentations,
  requestSourceEditorLanguageServiceCompletion,
  requestSourceEditorLanguageServiceCompletionItemResolve,
  requestSourceEditorLanguageServiceDocumentColors,
  requestSourceEditorLanguageServiceDocumentLinks,
  requestSourceEditorLanguageServiceDocumentSymbols,
  requestSourceEditorLanguageServiceWorkspaceSymbols,
  requestSourceEditorLanguageServiceExecuteCommand,
  requestSourceEditorLanguageServiceFileSystemChange,
  requestSourceEditorLanguageServiceFoldingRanges,
  requestSourceEditorLanguageServiceFormatting,
  requestSourceEditorLanguageServiceInlayHintResolve,
  requestSourceEditorLanguageServiceInlayHints,
  requestSourceEditorLanguageServiceRangeFormatting,
  requestSourceEditorLanguageServiceReferences,
  requestSourceEditorLanguageServiceRename,
  requestSourceEditorWillRenameFiles,
  type SourceEditorFileRename,
  requestSourceEditorLanguageServiceSelectionRanges,
  requestSourceEditorLanguageServiceSemanticTokens,
  requestSourceEditorLanguageServiceSemanticTokensDelta
} from './requests'

export { forwardSourceEditorLanguageServiceNotifications } from './requests'

export type SourceEditorLanguageServiceRequestMethod =
  | 'initialize'
  | 'codeAction/resolve'
  | 'completionItem/resolve'
  | 'inlayHint/resolve'
  | 'tinymist/fsChange'
  | 'workspace/executeCommand'
  | 'workspace/symbol'
  | 'workspace/willRenameFiles'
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
      | unknown,
    signal?: AbortSignal
  ): Promise<unknown>
}

export interface SourceEditorLanguageServiceClient {
  requestWillRenameFiles<TResponse = unknown>(request: {
    files: SourceEditorFileRename[]
    signal?: AbortSignal
  }): Promise<TResponse>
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
  requestWorkspaceSymbols<TResponse = unknown>({
    query
  }: {
    query: string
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
    signal?: AbortSignal
  }): Promise<TResponse>
  executeCommand<TResponse = unknown>({
    command,
    args
  }: {
    command: string
    args?: unknown[]
    signal?: AbortSignal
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
    requestWillRenameFiles({ files, signal }) {
      return requestSourceEditorWillRenameFiles({ transport, files, signal })
    },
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
          [createMonacoSourceEditorUriKey(document.uri)]: document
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
        const uriKey = createMonacoSourceEditorUriKey(document.uri)
        const { [uriKey]: _closedDocument, ...openDocuments } = documentsByUri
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

    requestWorkspaceSymbols({ query }) {
      return requestSourceEditorLanguageServiceWorkspaceSymbols({
        transport,
        method: 'workspace/symbol',
        query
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
          diagnostics: readSourceEditorLanguageServiceDiagnostics(
            state.diagnostics,
            document.uri
          ),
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

    requestFileSystemChange({ params, signal }) {
      return requestSourceEditorLanguageServiceFileSystemChange({
        transport,
        method: 'tinymist/fsChange',
        params, signal
      })
    },

    executeCommand({ command, args, signal }) {
      return requestSourceEditorLanguageServiceExecuteCommand({
        transport,
        method: 'workspace/executeCommand',
        signal,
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

      const document = documentsByUri[createMonacoSourceEditorUriKey(uri)]
      return document ? createSourceEditorDiagnosticMarkers({ document, diagnostics }) : []
    }
  }
}
