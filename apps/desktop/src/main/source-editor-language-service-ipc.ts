import {
  SOURCE_EDITOR_LANGUAGE_SERVICE_CHANNELS,
  type SourceEditorLanguageServiceNotification,
  type SourceEditorLanguageServiceRequest,
  type SourceEditorLanguageServiceServerNotification
} from '../shared/source-editor-language-service'
import { createTinymistWorkspaceConfigurationResponse } from '../shared/tinymist-client-config'
import {
  createDefaultTinymistLspProcessOptions,
  createTinymistLspTransport,
  type LspJsonRpcMessage,
  type LspProcessOptions,
  type TinymistLspTransport
} from './source-editor-lsp-transport'

export interface SourceEditorLanguageService {
  request(method: string, params: unknown): Promise<unknown>
  notify(method: string, params: unknown): Promise<void>
  onNotification(
    handler: (notification: SourceEditorLanguageServiceServerNotification) => void
  ): () => void
  dispose?(): void
}

export interface SourceEditorLanguageServiceIpcMainLike {
  handle(
    channel: string,
    handler: (event: unknown, request: unknown) => unknown | Promise<unknown>
  ): void
}

export interface SourceEditorLanguageServiceWebContentsLike {
  send(channel: string, payload: unknown): void
}

export type CreateTinymistLspTransport = (options: {
  process: LspProcessOptions
}) => TinymistLspTransport

export function createSourceEditorLanguageService(
  process: LspProcessOptions = createDefaultTinymistLspProcessOptions(),
  createTransport: CreateTinymistLspTransport = createTinymistLspTransport
): SourceEditorLanguageService {
  let transport: TinymistLspTransport | null = null
  let stopTransportNotifications: (() => void) | null = null
  let stopTransportRequests: (() => void) | null = null
  let initializePromise: Promise<unknown> | null = null
  let initializedNotificationSent = false
  const notificationHandlers = new Set<
    (notification: SourceEditorLanguageServiceServerNotification) => void
  >()

  function getTransport(): TinymistLspTransport {
    if (!transport) {
      transport = createTransport({ process })
      stopTransportNotifications = transport.onNotification((notification) => {
        if (!notification.method) {
          return
        }

        for (const handler of notificationHandlers) {
          handler({
            method: notification.method,
            params: notification.params
          })
        }
      })
      stopTransportRequests = transport.onRequest(handleTinymistServerRequest)
    }

    return transport
  }

  return {
    request(method, params) {
      if (method === 'initialize') {
        if (!initializePromise) {
          initializePromise = getTransport().request(method, params).catch((error: unknown) => {
            initializePromise = null
            initializedNotificationSent = false
            throw error
          })
        }

        return initializePromise
      }

      return getTransport().request(method, params)
    },
    notify(method, params) {
      if (method === 'initialized') {
        if (initializedNotificationSent) {
          return Promise.resolve()
        }

        initializedNotificationSent = true
      }

      return getTransport().notify(method, params)
    },
    onNotification(handler) {
      notificationHandlers.add(handler)
      return () => {
        notificationHandlers.delete(handler)
      }
    },
    dispose() {
      stopTransportNotifications?.()
      stopTransportNotifications = null
      stopTransportRequests?.()
      stopTransportRequests = null
      transport?.dispose()
      transport = null
      initializePromise = null
      initializedNotificationSent = false
      notificationHandlers.clear()
    }
  }
}

export function handleTinymistServerRequest(request: LspJsonRpcMessage): unknown {
  if (request.method === 'workspace/configuration') {
    return createTinymistWorkspaceConfigurationResponse(request.params)
  }

  return null
}

export function registerSourceEditorLanguageServiceIpc(
  ipcMain: SourceEditorLanguageServiceIpcMainLike,
  service: SourceEditorLanguageService
): void {
  ipcMain.handle(SOURCE_EDITOR_LANGUAGE_SERVICE_CHANNELS.request, (_event, request) => {
    const message = request as SourceEditorLanguageServiceRequest
    return service.request(message.method, message.params)
  })
  ipcMain.handle(SOURCE_EDITOR_LANGUAGE_SERVICE_CHANNELS.notify, (_event, request) => {
    const message = request as SourceEditorLanguageServiceNotification
    return service.notify(message.method, message.params)
  })
}

export function forwardSourceEditorLanguageServiceNotifications({
  service,
  webContents
}: {
  service: SourceEditorLanguageService
  webContents: SourceEditorLanguageServiceWebContentsLike
}): () => void {
  return service.onNotification((notification) => {
    webContents.send(SOURCE_EDITOR_LANGUAGE_SERVICE_CHANNELS.serverNotification, notification)
  })
}
