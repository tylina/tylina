import { createRemoteBrowserRuntime } from '@tylina/browser-host/remote-runtime'
import type { WorkspaceFileResolver } from '@tylina/document-intelligence/protocol'
import type { SourceEditorLanguageServiceServerNotification } from '@tylina/editor-host/source-editor-language-service'
import type { RpcPeer } from '@tylina/editor-host/message-port-rpc'
import type { RuntimeRequest } from '@tylina/embed/types'

export function createEmbeddedRemoteRuntime(peer: RpcPeer, resolveFiles?: WorkspaceFileResolver) {
  const send = (request: RuntimeRequest) => peer.request('runtime', request)
  const listeners = new Set<(notification: SourceEditorLanguageServiceServerNotification) => void>()
  const runtime = createRemoteBrowserRuntime({
    request: send,
    onNotification(handler: (notification: SourceEditorLanguageServiceServerNotification) => void) {
      listeners.add(handler); return () => { listeners.delete(handler) }
    },
    // The parent owns the runtime connection; editor disposal still cancels file reads.
    dispose() {}
  }, resolveFiles)
  return {
    ...runtime,
    acceptNotification(notification: SourceEditorLanguageServiceServerNotification) { listeners.forEach((handler) => handler(notification)) }
  }
}
