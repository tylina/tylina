import { pathToFileURL } from 'node:url'

import type { SourceEditorLanguageService } from '../source-editor/language-service-ipc'
import { createTinymistClientConfiguration } from '@tylina/editor-host/tinymist-client-config'

export type ExecuteTinymistCommand = (command: string, args: unknown[]) => Promise<unknown>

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

  return async (command, args) => {
    await ensureInitialized()
    return service.request('workspace/executeCommand', {
      command,
      arguments: args
    })
  }
}
