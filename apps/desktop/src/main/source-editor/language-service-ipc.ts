import {
  SOURCE_EDITOR_LANGUAGE_SERVICE_CHANNELS,
  type SourceEditorLanguageServiceNotification,
  type SourceEditorLanguageServiceRequest,
  type SourceEditorLanguageServiceServerNotification
} from '@tylina/editor-host/source-editor-language-service'
import { createTinymistWorkspaceConfigurationResponse } from '@tylina/editor-host/tinymist-client-config'
import {
  createDefaultTinymistLspProcessOptions,
  createTinymistLspTransport,
  type LspJsonRpcMessage,
  type LspProcessOptions,
  type TinymistLspTransport
} from './lsp-transport'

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
  let initializeSessionKey: string | null = null
  let initializedNotificationSent = false
  const notificationHandlers = new Set<
    (notification: SourceEditorLanguageServiceServerNotification) => void
  >()

  function disposeTransport(): void {
    stopTransportNotifications?.()
    stopTransportNotifications = null
    stopTransportRequests?.()
    stopTransportRequests = null
    transport?.dispose()
    transport = null
    initializePromise = null
    initializeSessionKey = null
    initializedNotificationSent = false
  }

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
        const nextInitializeSessionKey = createInitializeSessionKey(params)
        if (initializePromise && initializeSessionKey !== nextInitializeSessionKey) {
          disposeTransport()
        }

        if (!initializePromise) {
          initializeSessionKey = nextInitializeSessionKey
          const initializingSessionKey = nextInitializeSessionKey
          const initializeRequest = getTransport().request(method, params)
          initializePromise = initializeRequest.catch((error: unknown) => {
            if (initializeSessionKey === initializingSessionKey) {
              initializePromise = null
              initializeSessionKey = null
              initializedNotificationSent = false
            }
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
      disposeTransport()
      notificationHandlers.clear()
    }
  }
}

function createInitializeSessionKey(params: unknown): string {
  if (!isRecord(params)) {
    return ''
  }

  const rootUri = typeof params.rootUri === 'string' ? params.rootUri : ''
  const workspaceFolders = Array.isArray(params.workspaceFolders)
    ? params.workspaceFolders.map(createWorkspaceFolderKey).join('\n')
    : ''
  return `${rootUri}\n${workspaceFolders}`
}

function createWorkspaceFolderKey(folder: unknown): string {
  if (!isRecord(folder)) {
    return ''
  }

  const uri = typeof folder.uri === 'string' ? folder.uri : ''
  const name = typeof folder.name === 'string' ? folder.name : ''
  return `${uri}\t${name}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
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
