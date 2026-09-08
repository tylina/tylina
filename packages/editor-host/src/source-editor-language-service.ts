/** Runtime lifecycle notification, consumed by the host adapter before ordinary LSP notifications. */
export const SOURCE_EDITOR_LANGUAGE_SERVICE_RESET_NOTIFICATION = 'tylina/languageServiceReset'

export const SOURCE_EDITOR_LANGUAGE_SERVICE_CHANNELS = {
  cancelRequest: 'tylina:source-editor-language-service:cancel-request',
  request: 'tylina:source-editor-language-service:request',
  notify: 'tylina:source-editor-language-service:notify',
  serverNotification: 'tylina:source-editor-language-service:server-notification',
  reset: 'tylina:source-editor-language-service:reset'
} as const

export interface SourceEditorLanguageServiceRequest {
  requestId?: string
  method: string
  params: unknown
}

export interface SourceEditorLanguageServiceNotification {
  method: string
  params: unknown
}

export interface SourceEditorLanguageServiceServerNotification {
  method: string
  params?: unknown
}

export interface SourceEditorLanguageServiceReset {
  /** The initiating session already prepared a new mirror for this root. */
  initializingRootUri?: string
}

export interface SourceEditorLanguageServiceApi {
  /** Invalidate client mirrors after an engine restart; canonical editor state is retained. */
  onReset?(handler: (event: SourceEditorLanguageServiceReset) => void): () => void
  cancelRequest(requestId: string): Promise<void>
  request(request: SourceEditorLanguageServiceRequest): Promise<unknown>
  notify(notification: SourceEditorLanguageServiceNotification): Promise<void>
  onNotification(
    handler: (notification: SourceEditorLanguageServiceServerNotification) => void
  ): () => void
}
