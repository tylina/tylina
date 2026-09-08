import type { IpcRenderer, IpcRendererEvent } from 'electron'
import { SOURCE_EDITOR_LANGUAGE_SERVICE_CHANNELS, type SourceEditorLanguageServiceApi } from '@tylina/editor-host/source-editor-language-service'

export function createLanguageServicePreload(ipc: Pick<IpcRenderer, 'invoke' | 'on' | 'removeListener'>): SourceEditorLanguageServiceApi {
  function subscribe<T>(channel: string, handler: (value: T) => void) {
    const listener = (_event: IpcRendererEvent, value: T) => handler(value)
    ipc.on(channel, listener)
    return () => { ipc.removeListener(channel, listener) }
  }
  return {
    cancelRequest: (requestId) => ipc.invoke(SOURCE_EDITOR_LANGUAGE_SERVICE_CHANNELS.cancelRequest, requestId),
    request: (request) => ipc.invoke(SOURCE_EDITOR_LANGUAGE_SERVICE_CHANNELS.request, request),
    notify: (notification) => ipc.invoke(SOURCE_EDITOR_LANGUAGE_SERVICE_CHANNELS.notify, notification),
    onNotification: (handler) => subscribe(SOURCE_EDITOR_LANGUAGE_SERVICE_CHANNELS.serverNotification, handler),
    onReset: (handler) => subscribe(SOURCE_EDITOR_LANGUAGE_SERVICE_CHANNELS.reset, handler)
  }
}
