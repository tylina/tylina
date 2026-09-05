import { createTinymistClient } from '@tylina/document-intelligence/protocol'
import type { EmbeddedRuntime } from '@tylina/embed/types'

/** Translate the embedding carrier into the same capabilities used by local WASM Workers. */
export function createRemoteBrowserRuntime(runtime: EmbeddedRuntime) {
  const compiler = (channel: 'compiler' | 'commands') => createTinymistClient({
    request: (payload) => runtime.request({ channel, payload }),
    dispose() { runtime.dispose() }
  })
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
