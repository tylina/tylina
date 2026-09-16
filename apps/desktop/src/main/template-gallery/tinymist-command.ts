import { pathToFileURL } from 'node:url'

import type { SourceEditorLanguageService } from '@tylina/node-runtime/language-service'
import { createTinymistClientConfiguration } from '@tylina/editor-host/tinymist-client-config'

export type ExecuteTinymistCommand = (
  command: string,
  args: unknown[],
  signal?: AbortSignal
) => Promise<unknown>

export function createTemplateTinymistCommandExecutor({
  service,
  rootPath,
  workspaceName = 'Tylina Templates'
}: {
  service: Pick<SourceEditorLanguageService, 'request' | 'notify'>
  rootPath: string
  workspaceName?: string
}): ExecuteTinymistCommand {
  let initializePromise: Promise<unknown> | null = null

  async function ensureInitialized(): Promise<void> {
    if (!initializePromise) {
      const rootUri = pathToFileURL(`${rootPath}/`).toString()
      initializePromise = service
        .request('initialize', {
          processId: null,
          rootPath,
          rootUri,
          capabilities: {
            workspace: {
              configuration: true,
              executeCommand: {
                dynamicRegistration: false
              },
              workspaceFolders: true
            }
          },
          initializationOptions: createTinymistClientConfiguration(),
          workspaceFolders: [{ uri: rootUri, name: workspaceName }]
        })
        .then(async (result) => {
          await service.notify('initialized', {})
          return result
        })
        .catch((error) => {
          initializePromise = null
          throw error
        })
    }

    await initializePromise
  }

  return async (command, args, signal) => {
    await ensureInitialized()
    signal?.throwIfAborted()
    return service.request('workspace/executeCommand', {
      command,
      arguments: args
    }, signal)
  }
}
