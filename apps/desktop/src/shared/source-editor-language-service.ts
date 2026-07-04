export const SOURCE_EDITOR_LANGUAGE_SERVICE_CHANNELS = {
  request: 'tylina:source-editor-language-service:request',
  notify: 'tylina:source-editor-language-service:notify',
  serverNotification: 'tylina:source-editor-language-service:server-notification'
} as const

export interface SourceEditorLanguageServiceRequest {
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

export interface SourceEditorLanguageServiceApi {
  request(request: SourceEditorLanguageServiceRequest): Promise<unknown>
  notify(notification: SourceEditorLanguageServiceNotification): Promise<void>
  onNotification(
    handler: (notification: SourceEditorLanguageServiceServerNotification) => void
  ): () => void
}
