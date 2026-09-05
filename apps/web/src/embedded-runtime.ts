import { createTinymistClient } from '@tylina/document-intelligence/protocol'
import type { SourceEditorLanguageServiceServerNotification } from '@tylina/editor-host/source-editor-language-service'
import type { RpcPeer } from '@tylina/editor-host/message-port-rpc'
import type { RuntimeRequest } from '@tylina/embed/types'

export function createEmbeddedRemoteRuntime(peer: RpcPeer) {
  const send = (request: RuntimeRequest) => peer.request('runtime', request)
  const listeners = new Set<(notification: SourceEditorLanguageServiceServerNotification) => void>()
  const compiler = (channel: 'compiler' | 'commands') => createTinymistClient({
    request: (payload) => send({ channel, payload }), dispose() { /* Parent owns the runtime connection. */ }
  })
  return {
    compiler: compiler('compiler'), sourceCommands: compiler('commands'),
    languageService: {
      request: (payload: { method: string; params: unknown }) => send({ channel: 'language', type: 'request', payload }),
      async notify(payload: { method: string; params: unknown }) { await send({ channel: 'language', type: 'notification', payload }) },
      onNotification(handler: (notification: SourceEditorLanguageServiceServerNotification) => void) {
        listeners.add(handler); return () => { listeners.delete(handler) }
      },
      dispose() { listeners.clear() }
    },
    acceptNotification(notification: SourceEditorLanguageServiceServerNotification) { listeners.forEach((handler) => handler(notification)) }
  }
}
