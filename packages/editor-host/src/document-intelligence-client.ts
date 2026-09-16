import { createRequestCancellationScope } from './request-cancellation'
import type { WorkspaceState } from '@tylina/document-intelligence'
import type { TinymistClient } from '@tylina/document-intelligence/protocol'
import type { TylinaApi } from './document-intelligence'

const sourceCommandWorkspace: WorkspaceState = {
  rootPath: '/untitled', mainFilePath: '/untitled/main.typ', rootAccess: 'memory',
  files: { '/untitled/main.typ': { path: '/untitled/main.typ', contents: '' } },
  resources: {}, sourceRevision: 0, renderGeneration: 0
}

/** Adapt the shared compiler client to the editor's host boundary. */
export function createDocumentIntelligenceHost(
  client: TinymistClient,
  sourceCommands: TinymistClient = client
): TylinaApi['documentIntelligence'] {
  const requests = createRequestCancellationScope()
  return {
    ...client,
    cancelRequest: requests.cancel,
    compileToSvgPages: ({ requestId, ...request }) => requests.run(requestId, (signal) => client.compileToSvgPages(request, signal)),
    compilePresentationModel: ({ requestId, ...request }) =>
      requests.run(requestId, (signal) => client.compilePresentationModel(request, signal)),
    evaluateExpression: ({ requestId, ...request }) =>
      requests.run(requestId, (signal) => client.evaluateExpression(request, signal)),
    prepareSourceEdit: (request) => sourceCommands.prepareSourceEdit(request),
    prepareSourceCommand: (request) => sourceCommands.prepareSourceCommand({
      ...request, workspace: sourceCommandWorkspace
    })
  }
}
