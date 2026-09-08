import { EngineOperationCancelled, type ObserveEngineOperation } from '@tylina/document-intelligence/protocol'
import { createOwnedLspRequest } from '@tylina/editor-host/owned-lsp-request'
import type { SourceEditorLanguageServiceReset, SourceEditorLanguageServiceServerNotification } from '@tylina/editor-host/source-editor-language-service'
import { createTinymistWorkspaceConfigurationResponse } from '@tylina/editor-host/tinymist-client-config'
import { createTinymistLspTransport, type LspJsonRpcMessage, type LspProcessOptions, type TinymistLspTransport } from './lsp-transport'

export interface SourceEditorLanguageService {
  request(method: string, params: unknown, signal?: AbortSignal): Promise<unknown>
  notify(method: string, params: unknown): Promise<void>
  onNotification(
    handler: (notification: SourceEditorLanguageServiceServerNotification) => void
  ): () => void
  onReset?(handler: (event: SourceEditorLanguageServiceReset) => void): () => void
  dispose?(): void
}

export type CreateTinymistLspTransport = (options: {
  process: LspProcessOptions
}) => TinymistLspTransport

export function createSourceEditorLanguageService(
  process: LspProcessOptions,
  createTransport: CreateTinymistLspTransport = createTinymistLspTransport,
  observeOperation?: ObserveEngineOperation
): SourceEditorLanguageService {
  let disposed = false
  let transport: TinymistLspTransport | null = null
  let stopTransportNotifications: (() => void) | null = null
  let stopTransportRequests: (() => void) | null = null
  let initialization: ReturnType<typeof createOwnedLspRequest> | null = null
  const resetHandlers = new Set<(event: SourceEditorLanguageServiceReset) => void>()
  let initializeSessionKey: string | null = null
  let initializedNotificationSent = false
  const notificationHandlers = new Set<
    (notification: SourceEditorLanguageServiceServerNotification) => void
  >()

  function disposeTransport(reason?: Error): void {
    stopTransportNotifications?.()
    stopTransportNotifications = null
    stopTransportRequests?.()
    stopTransportRequests = null
    const previous = transport
    transport = null
    previous?.dispose(reason)
    initialization = null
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

  function ownRequest(current: TinymistLspTransport, kind: string, request: Promise<unknown>) {
    let settled = false
    const cancel = () => {
      if (settled || transport !== current) return
      // The pinned Tinymist does not handle $/cancelRequest. Stop the owner and invalidate client mirrors.
      disposeTransport(new EngineOperationCancelled())
      for (const handler of resetHandlers) handler({})
    }
    const finish = observeOperation?.({ kind, cancel })
    return createOwnedLspRequest(request.finally(() => { settled = true; finish?.() }), cancel)
  }

  return {
    request(method, params, signal) {
      if (signal?.aborted) return Promise.reject(signal.reason)
      if (disposed) return Promise.reject(new Error('Tinymist language service disposed'))
      if (method === 'initialize') {
        const nextInitializeSessionKey = createInitializeSessionKey(params)
        if (initialization && initializeSessionKey !== nextInitializeSessionKey) {
          disposeTransport()
        }

        if (!initialization) {
          initializeSessionKey = nextInitializeSessionKey
          const current = getTransport()
          const initializeRequest = current.request(method, params)
          initialization = ownRequest(current, method, initializeRequest.catch((error: unknown) => {
            if (transport === current) {
              initialization = null
              initializeSessionKey = null
              initializedNotificationSent = false
            }
            throw error
          }))
        }

        return initialization.wait(signal)
      }

      const current = getTransport()
      return ownRequest(current, method, current.request(method, params)).wait(signal)
    },
    notify(method, params) {
      if (disposed) return Promise.reject(new Error('Tinymist language service disposed'))
      if (method === 'initialized') {
        if (initializedNotificationSent) {
          return Promise.resolve()
        }

        initializedNotificationSent = true
      }

      return getTransport().notify(method, params)
    },
    onNotification(handler) {
      if (disposed) return () => undefined
      notificationHandlers.add(handler)
      return () => {
        notificationHandlers.delete(handler)
      }
    },
    onReset(handler) {
      if (disposed) return () => undefined
      resetHandlers.add(handler)
      return () => { resetHandlers.delete(handler) }
    },
    dispose() {
      disposed = true
      disposeTransport()
      notificationHandlers.clear()
      resetHandlers.clear()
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

