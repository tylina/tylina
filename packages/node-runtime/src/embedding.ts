import { createRestartingSidecarTransport } from '@tylina/document-intelligence/node'
import type { EmbeddedRuntime } from '@tylina/embed/types'
import { createSourceEditorLanguageService } from './language-service'
import type { LspProcessOptions } from './lsp-transport'

/** Each editor owns separate preview, command and LSP sessions. Paths and bytes stay virtual. */
export function createNativeEmbeddingRuntime(options: {
  sidecar: LspProcessOptions
  languageServer: LspProcessOptions
}): EmbeddedRuntime {
  const compiler = createRestartingSidecarTransport(options.sidecar)
  const commands = createRestartingSidecarTransport(options.sidecar)
  const language = createSourceEditorLanguageService(options.languageServer)
  let disposed = false
  return {
    async request(request, signal) {
      signal?.throwIfAborted()
      if (disposed) throw new Error('Tylina native runtime disposed')
      if (request.channel === 'language') {
        return request.type === 'notification'
          ? language.notify(request.payload.method, request.payload.params)
          : language.request(request.payload.method, request.payload.params)
      }
      if (request.channel !== 'compiler' && request.channel !== 'commands') throw new Error('Unknown runtime channel')
      // The browser supplies canonical bytes, including resolved dependencies. It cannot grant disk access.
      const payload = { ...request.payload, workspace: { ...request.payload.workspace, allowWorkspaceDisk: false } }
      return (request.channel === 'compiler' ? compiler : commands).request(payload, signal)
    },
    onNotification: language.onNotification,
    dispose() {
      if (disposed) return
      disposed = true
      compiler.dispose(); commands.dispose(); language.dispose?.()
    }
  }
}
