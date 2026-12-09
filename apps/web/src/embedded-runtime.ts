import type { SourceEditorLanguageServiceServerNotification } from '@tylina/editor-host/source-editor-language-service'
import type { RpcPeer } from '@tylina/editor-host/message-port-rpc'
import type { EmbeddedRuntime, RuntimeRequest } from '@tylina/embed/types'

export function createEmbeddedRemoteRuntime(peer: RpcPeer): EmbeddedRuntime & { acceptNotification(notification: SourceEditorLanguageServiceServerNotification): void } {
  const lifetime = new AbortController()
  const send = (request: RuntimeRequest, signal?: AbortSignal) => peer.request('runtime', request, {
    signal: AbortSignal.any([lifetime.signal, ...signal ? [signal] : []])
  })
  const listeners = new Set<(notification: SourceEditorLanguageServiceServerNotification) => void>()
  return {
    request: send,
    onNotification(handler: (notification: SourceEditorLanguageServiceServerNotification) => void) {
      listeners.add(handler); return () => { listeners.delete(handler) }
    },
    // Keep the parent connection, but cancel this workspace’s outstanding requests.
    dispose() { lifetime.abort(); listeners.clear() },
    acceptNotification(notification: SourceEditorLanguageServiceServerNotification) { listeners.forEach((handler) => handler(notification)) }
  }
}
