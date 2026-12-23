import { BACKGROUND_CONTEXT } from '@earendil-works/pi-agent-core'
import { createTylinaToolDefinitions } from '@tylina/agent-tools/catalog'
import type { TylinaCommandCatalog } from '@tylina/agent-tools/commands'
import { ToolRegistry } from '@tylina/agent-tools/registry'
import type { StoredAgentSession } from '../storage'
import type { runAgentTurn } from '../turn'
import type { JournalEntry } from '../journal'
import { createModelHttp } from '@tylina/agent-harness/http'
import { browserPiModel } from '@tylina/agent-harness/pi/catalog'
import { openBrowserPiSession } from './runtime'
import { projectPiConversation } from './projection'
import { createPiToolInfoResolver } from './tool-info'
import type { StoredToolImageDelivery } from '@tylina/agent-harness/tool-result-content'

const context = BACKGROUND_CONTEXT
const project = async (
  runtime: Awaited<ReturnType<typeof openBrowserPiSession>>,
  data: StoredAgentSession,
  tools: ToolRegistry,
  operations: TylinaCommandCatalog,
  currentImageDelivery: StoredToolImageDelivery
) => {
  const watch = await runtime.lane.watch(context)
  try {
    const view = projectPiConversation(watch.snapshot, createPiToolInfoResolver({
      tools,
      operations,
      previous: data.journal
    }), currentImageDelivery)
    data.journal = view.journal; data.usage = view.usage
    data.title = await runtime.harness.getName(context) ?? data.title
    if (view.interrupted) data.outcome = { status: 'failed', error: 'This Pi response was interrupted. Completed edits were kept; inspect the document before continuing.' }
  } finally { watch.unsubscribe() }
}

export async function runBrowserPiTurn(options: Parameters<typeof runAgentTurn>[0] & {
  storageName: string
  data: StoredAgentSession
  operations: ToolRegistry
  prompt: Extract<JournalEntry, { kind: 'user' }> & { content: string }
  accepted(): Promise<void>
  modelContextWindow?: number
}) {
  const { data, prompt } = options
  const runtime = await openBrowserPiSession({ ...options, sessionId: data.id, rootPath: data.rootPath,
    createIfMissing: data.journal.length === 0,
    model: browserPiModel(data.model, data.connectionId, options.images, options.modelContextWindow),
    systemPrompt: data.messages.filter((message) => message.role === 'system').map((message) => message.content).join('\n'),
    async onAccepted() { await options.accepted(); await runtime.harness.setName(data.title, context) }
  })
  try {
    await runtime.lane.setThinkingLevel(options.request.thinking?.type === 'disabled' || options.request.reasoning?.enabled === false ? 'off' : 'high', context)
    const { content, ...metadata } = prompt
    await runtime.prompt(content, prompt.id, metadata)
  } finally {
    try {
      await project(
        runtime,
        data,
        options.tools,
        options.operations,
        options.images ? 'unknown' : 'withheld'
      )
    }
    finally { await runtime.close() }
  }
}

/** Read only: no model discovery, credential requirement, tool execution, or recovery drive. */
export async function readBrowserPiConversation(
  storageName: string,
  data: StoredAgentSession
) {
  // Empty conversations can exist before their first Pi admission.
  const { createPiFileSystem } = await import('./files')
  const fs = createPiFileSystem(storageName, data.id)
  try {
    const files = await fs.listDir('/sessions', context)
    if (!files.ok && files.error.code === 'not_found' && data.journal.length === 0) return
    if (!files.ok) throw files.error
  } finally { await fs.cleanup(context) }
  const runtime = await openBrowserPiSession({ storageName, sessionId: data.id, rootPath: data.rootPath,
    createIfMissing: false, model: browserPiModel(data.model, data.connectionId), http: createModelHttp(),
    connection: { baseUrl: 'https://api.deepseek.com', apiKey: '' }, request: { model: data.model },
    signal: new AbortController().signal, images: false, systemPrompt: '', tools: new ToolRegistry(),
    emit() {}, async verifyCompletion() { throw new Error('A read-only Pi session cannot execute') } })
  try {
    await project(
      runtime,
      data,
      new ToolRegistry(),
      createTylinaToolDefinitions(),
      'unknown'
    )
  } finally { await runtime.close() }
}
