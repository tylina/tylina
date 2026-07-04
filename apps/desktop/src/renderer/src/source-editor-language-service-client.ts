import {
  closeSourceEditorLanguageServiceDocument,
  createSourceEditorDiagnosticMarkers,
  createSourceEditorTextDocumentPositionParams,
  publishSourceEditorLanguageServiceDiagnostics,
  syncSourceEditorLanguageServiceDocument,
  type SourceEditorDiagnosticMarker,
  type SourceEditorLanguageServiceDiagnostic,
  type SourceEditorLanguageServiceNotification,
  type SourceEditorLanguageServiceState,
  type SourceEditorTextDocumentContentChange,
  type SourceEditorTextDocumentPositionParams
} from './source-editor-language-service-bridge'
import type { SourceEditorDocument } from './source-editor-model'

export type SourceEditorLanguageServiceRequestMethod =
  | 'initialize'
  | 'textDocument/completion'
  | 'textDocument/hover'

export interface SourceEditorLanguageServiceTransport {
  notify(
    method: SourceEditorLanguageServiceNotification['method'] | 'initialized',
    params: SourceEditorLanguageServiceNotification['params'] | Record<string, never>
  ): void | Promise<void>
  request?(
    method: SourceEditorLanguageServiceRequestMethod,
    params: SourceEditorTextDocumentPositionParams | unknown
  ): Promise<unknown>
}

export interface SourceEditorLanguageServiceClient {
  getState(): SourceEditorLanguageServiceState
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
    offset
  }: {
    document: SourceEditorDocument
    offset: number
  }): Promise<TResponse>
  requestHover<TResponse = unknown>({
    document,
    offset
  }: {
    document: SourceEditorDocument
    offset: number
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

    requestCompletion({ document, offset }) {
      return requestSourceEditorLanguageService({
        transport,
        method: 'textDocument/completion',
        document,
        offset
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
