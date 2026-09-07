import { createTinymistClient, createWorkspaceFileTransport, type WorkspaceFileResolver } from '@tylina/document-intelligence/protocol'
import type { EmbeddedRuntime } from '@tylina/embed/types'

/** Translate the embedding carrier into the same capabilities used by local WASM Workers. */
export function createRemoteBrowserRuntime(runtime: EmbeddedRuntime, resolveFiles?: WorkspaceFileResolver) {
  const compiler = (channel: 'compiler' | 'commands') => {
    const transport = {
      request: (payload: import('@tylina/document-intelligence/protocol').SidecarRequest, signal?: AbortSignal) => runtime.request({ channel, payload }, signal),
      dispose() { runtime.dispose() }
    }
    return createTinymistClient(resolveFiles ? createWorkspaceFileTransport(transport, resolveFiles) : transport)
  }
  return {
    compiler: compiler('compiler'), sourceCommands: compiler('commands'),
    languageService: {
      request: (payload: { method: string; params: unknown }) => runtime.request({ channel: 'language', type: 'request', payload }),
      async notify(payload: { method: string; params: unknown }) { await runtime.request({ channel: 'language', type: 'notification', payload }) },
      onNotification: runtime.onNotification,
      dispose() { runtime.dispose() }
    }
  }
}
