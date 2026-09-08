import {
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
  type SourceEditorColor,
  type SourceEditorCompletionContext,
  type SourceEditorFileSystemChangeParams,
  type SourceEditorFormattingOptions,
  type SourceEditorLanguageServiceDiagnostic,
  type SourceEditorLanguageServiceNotification
} from './bridge'
import type { SourceEditorDocument, SourceEditorSelection } from '../model'
import type {
  SourceEditorLanguageServiceRequestMethod,
  SourceEditorLanguageServiceTransport
} from './client'

export interface SourceEditorFileRename {
  oldUri: string
  newUri: string
}

/** Ask before mutating paths; the caller must accept these edits with the same rename transaction. */
export async function requestSourceEditorWillRenameFiles<TResponse>({ transport, files, signal }: {
  transport: SourceEditorLanguageServiceTransport
  files: SourceEditorFileRename[]
  signal?: AbortSignal
}): Promise<TResponse> {
  signal?.throwIfAborted()
  if (!transport.request) throw new Error('Source editor language service transport does not support workspace/willRenameFiles')
  return await transport.request('workspace/willRenameFiles', { files }, signal) as TResponse
}

export async function requestSourceEditorLanguageServiceExecuteCommand<TResponse>({
  transport,
  method,
  command,
  args,
  signal
}: {
  transport: SourceEditorLanguageServiceTransport
  method: 'workspace/executeCommand'
  command: string
  args?: unknown[]
  signal?: AbortSignal
}): Promise<TResponse> {
  if (!transport.request) {
    throw new Error(
      `Source editor language service transport does not support request/response: ${method}`
    )
  }

  const response = await transport.request(
    method,
    createSourceEditorWorkspaceExecuteCommandParams({ command, args }),
    signal
  )
  return response as TResponse
}

export async function requestSourceEditorLanguageServiceFileSystemChange<TResponse>({
  transport,
  method,
  params,
  signal
}: {
  transport: SourceEditorLanguageServiceTransport
  method: 'tinymist/fsChange'
  params: SourceEditorFileSystemChangeParams
  signal?: AbortSignal
}): Promise<TResponse> {
  if (!transport.request) {
    throw new Error(
      `Source editor language service transport does not support request/response: ${method}`
    )
  }

  const response = await transport.request(method, params, signal)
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

export async function requestSourceEditorLanguageServiceCompletion<TResponse>({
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

export async function requestSourceEditorLanguageServiceCompletionItemResolve<TResponse>({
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

export async function requestSourceEditorLanguageServiceCodeActions<TResponse>({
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

export async function requestSourceEditorLanguageServiceCodeActionResolve<TResponse>({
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

export async function requestSourceEditorLanguageServiceDocumentSymbols<TResponse>({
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

export async function requestSourceEditorLanguageServiceWorkspaceSymbols<TResponse>({
  transport,
  method,
  query
}: {
  transport: SourceEditorLanguageServiceTransport
  method: 'workspace/symbol'
  query: string
}): Promise<TResponse> {
  if (!transport.request) {
    throw new Error(
      `Source editor language service transport does not support request/response: ${method}`
    )
  }
  return await transport.request(method, { query }) as TResponse
}

export async function requestSourceEditorLanguageServiceDocumentLinks<TResponse>({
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

export async function requestSourceEditorLanguageServiceFoldingRanges<TResponse>({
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

export async function requestSourceEditorLanguageServiceDocumentColors<TResponse>({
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

export async function requestSourceEditorLanguageServiceColorPresentations<TResponse>({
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

export async function requestSourceEditorLanguageServiceInlayHints<TResponse>({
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

export async function requestSourceEditorLanguageServiceInlayHintResolve<TResponse>({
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

export async function requestSourceEditorLanguageServiceReferences<TResponse>({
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

export async function requestSourceEditorLanguageServiceSelectionRanges<TResponse>({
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

export async function requestSourceEditorLanguageServiceSemanticTokens<TResponse>({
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

export async function requestSourceEditorLanguageServiceSemanticTokensDelta<TResponse>({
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

export async function requestSourceEditorLanguageServiceFormatting<TResponse>({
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

export async function requestSourceEditorLanguageServiceRangeFormatting<TResponse>({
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

export async function requestSourceEditorLanguageServiceRename<TResponse>({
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

export async function requestSourceEditorLanguageService<TResponse>({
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
