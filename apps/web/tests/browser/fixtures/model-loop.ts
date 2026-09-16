import { createModelHttp } from '../../../../../packages/browser-host/src/agent/http'
import { runAgentTurn } from '../../../../../packages/browser-host/src/agent/turn'
import { createTylinaMcpToolService } from '@tylina/agent-tools/tools'
import { createTylinaToolRegistry } from '@tylina/agent-tools/catalog'
import { createTylinaCommandRegistry } from '@tylina/agent-tools/commands'
import { createMemoryMcpWorkspaceSnapshot } from '@tylina/agent-tools/memory-snapshot'
import { createBrowserCompiler } from '../../../../../packages/wasm-runtime/src'
import { createPersistedDraftWorkspaceRootPath, createVirtualWorkspacePath } from '@tylina/editor-host/virtual-workspace-path'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import type { ChatMessage } from '../../../../../packages/browser-host/src/agent/protocol'

export async function verifyModelLoop(baseUrl: string, images: boolean) {
  const rootPath = createPersistedDraftWorkspaceRootPath(crypto.randomUUID())
  const mainFilePath = createVirtualWorkspacePath({ rootPath, relativePath: 'main.typ' })
  const snapshot: PersistedWorkspaceRecord = { rootPath, mainFilePath, activeSourceFilePath: mainFilePath, resources: {},
    rootAccess: 'memory', files: { [mainFilePath]: { path: mainFilePath, contents: '#set page(width: 200pt, height: 200pt)\n= Actual compilation\n' } } }
  const compiler = createBrowserCompiler(), service = createTylinaMcpToolService({ rootPath, mainFilePath, intelligence: compiler,
    loadSnapshot: (request) => createMemoryMcpWorkspaceSnapshot(snapshot, request) })
  const messages: ChatMessage[] = [{ role: 'user', content: 'Check this document' }]
  const states: string[] = [], connection = { baseUrl, apiKey: 'browser-test-key' }, http = createModelHttp()
  let checkpoints = 0, deltas = ''
  try {
    const models = await http.models(connection)
    const operations = createTylinaToolRegistry(service)
    const tools = createTylinaCommandRegistry(
      operations.definitions(),
      operations.call.bind(operations)
    )
    await runAgentTurn({ http, connection, request: { model: models[0], thinking: { type: 'enabled' }, reasoning_effort: 'high' },
      tools, messages, images, signal: new AbortController().signal,
      emit(event) {
        if (event.type === 'tool') states.push(`${event.call.function.name}:${event.status}`)
        if (event.type === 'delta' && event.delta.kind !== 'tool') deltas += event.delta.text
      }, async checkpoint() { checkpoints++ }, async verifyCompletion() {
        return (await service.validateDocument()).valid ? null : 'Compile the current document'
      } })
    return { models, states, checkpoints, deltas, last: messages.at(-1) }
  } finally { compiler.dispose() }
}

export async function verifyModelCancel(baseUrl: string) {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(new Error('User stopped this turn')), 500)
  try {
    await createModelHttp().complete({ baseUrl, apiKey: 'browser-test-key' }, {
      model: 'fixture-model', messages: [{ role: 'user', content: 'Pending request' }]
    }, { signal: controller.signal })
    throw new Error('Cancellation unexpectedly completed successfully')
  } catch (error) {
    if (!(error instanceof Error) || error.message !== 'User stopped this turn') throw error
  } finally { clearTimeout(timer) }
}
