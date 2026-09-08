import { createRequestCancellationScope } from '@tylina/editor-host/request-cancellation'
import type { SourceEditorLanguageServiceRequest } from '@tylina/editor-host/source-editor-language-service'
import { SOURCE_EDITOR_LANGUAGE_SERVICE_RESET_NOTIFICATION, type SourceEditorLanguageServiceReset, type SourceEditorLanguageServiceServerNotification } from '@tylina/editor-host/source-editor-language-service'
import { createTinymistClient, createWorkspaceFileTransport, type WorkspaceFileResolver } from '@tylina/document-intelligence/protocol'
import type { EmbeddedRuntime } from '@tylina/embed/types'

/** Translate the embedding carrier into the same capabilities used by local WASM Workers. */
export function createRemoteBrowserRuntime(runtime: EmbeddedRuntime, resolveFiles?: WorkspaceFileResolver) {
  const requests = createRequestCancellationScope()
  const compiler = (channel: 'compiler' | 'commands') => {
    const transport = {
      request: (payload: import('@tylina/document-intelligence/protocol').SidecarRequest, signal?: AbortSignal) => runtime.request({ channel, payload }, signal),
      dispose() { requests.dispose(); runtime.dispose() }
    }
    return createTinymistClient(resolveFiles ? createWorkspaceFileTransport(transport, resolveFiles) : transport)
  }
  return {
    compiler: compiler('compiler'), sourceCommands: compiler('commands'),
    languageService: {
      cancelRequest: requests.cancel,
      request: ({ requestId, ...payload }: SourceEditorLanguageServiceRequest, signal?: AbortSignal) => requests.run(requestId,
        (ownedSignal) => runtime.request({ channel: 'language', type: 'request', payload },
          signal && ownedSignal ? AbortSignal.any([signal, ownedSignal]) : signal ?? ownedSignal)),
      async notify(payload: { method: string; params: unknown }) { await runtime.request({ channel: 'language', type: 'notification', payload }) },
      onNotification(handler: (notification: SourceEditorLanguageServiceServerNotification) => void) {
        return runtime.onNotification((notification) => {
          if (notification.method !== SOURCE_EDITOR_LANGUAGE_SERVICE_RESET_NOTIFICATION) handler(notification)
        })
      },
      onReset(handler: (event: SourceEditorLanguageServiceReset) => void) {
        return runtime.onNotification((notification) => {
          if (notification.method === SOURCE_EDITOR_LANGUAGE_SERVICE_RESET_NOTIFICATION) handler({})
        })
      },
      dispose() { requests.dispose(); runtime.dispose() }
    }
  }
}
