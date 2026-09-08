import { createEngineRequestCancellation } from '../engine-request-cancellation'
import { captureEngineCancellation } from '@tylina/editor-host/engine-cancellation-ipc'
import { SOURCE_EDITOR_LANGUAGE_SERVICE_CHANNELS, type SourceEditorLanguageServiceRequest, type SourceEditorLanguageServiceNotification } from '@tylina/editor-host/source-editor-language-service'
import type { SourceEditorLanguageService } from '@tylina/node-runtime/language-service'

export interface SourceEditorLanguageServiceIpcMainLike {
  handle(
    channel: string,
    handler: (event: unknown, request: unknown) => unknown | Promise<unknown>
  ): void
}

export interface SourceEditorLanguageServiceWebContentsLike {
  send(channel: string, payload: unknown): void
}

export function registerSourceEditorLanguageServiceIpc(
  ipcMain: SourceEditorLanguageServiceIpcMainLike,
  service: SourceEditorLanguageService
): void {
  const requests = createEngineRequestCancellation()
  ipcMain.handle(SOURCE_EDITOR_LANGUAGE_SERVICE_CHANNELS.cancelRequest, (event, id) => requests.cancel(event, id as string))
  ipcMain.handle(SOURCE_EDITOR_LANGUAGE_SERVICE_CHANNELS.request, (event, request) => {
    const message = request as SourceEditorLanguageServiceRequest
    return captureEngineCancellation(() => requests.run(event, message.requestId, (signal) => service.request(message.method, message.params, signal)))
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
  const stopNotifications = service.onNotification((notification) => {
    webContents.send(SOURCE_EDITOR_LANGUAGE_SERVICE_CHANNELS.serverNotification, notification)
  })
  const stopReset = service.onReset?.((event) => webContents.send(SOURCE_EDITOR_LANGUAGE_SERVICE_CHANNELS.reset, event))
  return () => { stopNotifications(); stopReset?.() }
}
