import { BACKGROUND_CONTEXT } from '@earendil-works/pi-agent-core'
import { ToolRegistry } from '@tylina/agent-tools/registry'
import type { StoredAgentSession } from '../storage'
import type { runAgentTurn } from '../turn'
import type { JournalEntry } from '../journal'
import { createModelHttp } from '../http'
import { browserPiModel } from './catalog'
import { openBrowserPiSession } from './runtime'
import { projectPiConversation } from './projection'

const context = BACKGROUND_CONTEXT
const restoredToolInfo: Readonly<Record<string, { title: string; edit: boolean }>> = {
  tylina: { title: 'Tylina', edit: true },
  read: { title: 'Read file', edit: false },
  edit: { title: 'Edit file', edit: true },
  write: { title: 'Write file', edit: true },
  remove: { title: 'Delete file', edit: true },
  list: { title: 'List directory', edit: false }
}
const project = async (runtime: Awaited<ReturnType<typeof openBrowserPiSession>>, data: StoredAgentSession, tools: ToolRegistry) => {
  const watch = await runtime.lane.watch(context)
  try {
    const definitions = tools.definitions()
    const view = projectPiConversation(watch.snapshot, (name) => {
      const definition = definitions.find((tool) => tool.name === name)
      return definition
        ? { title: definition.annotations.title, edit: definition.annotations.readOnlyHint === false }
        : restoredToolInfo[name] ?? { title: name, edit: false }
    })
    data.journal = view.journal; data.usage = view.usage
    data.title = await runtime.harness.getName(context) ?? data.title
    if (view.interrupted) data.outcome = { status: 'failed', error: 'This Pi response was interrupted. Completed edits were kept; inspect the document before continuing.' }
  } finally { watch.unsubscribe() }
}

export async function runBrowserPiTurn(options: Parameters<typeof runAgentTurn>[0] & {
  storageName: string
  data: StoredAgentSession
  prompt: Extract<JournalEntry, { kind: 'user' }> & { content: string }
  accepted(): Promise<void>
}) {
  const { data, prompt } = options
  const runtime = await openBrowserPiSession({ ...options, sessionId: data.id, rootPath: data.rootPath,
    createIfMissing: data.journal.length === 0, model: browserPiModel(data.model, data.connectionId, options.images),
    systemPrompt: data.messages.filter((message) => message.role === 'system').map((message) => message.content).join('\n'),
    async onAccepted() { await options.accepted(); await runtime.harness.setName(data.title, context) }
  })
  try {
    await runtime.lane.setThinkingLevel(options.request.thinking?.type === 'disabled' || options.request.reasoning?.enabled === false ? 'off' : 'high', context)
    const { content, ...metadata } = prompt
    await runtime.prompt(content, prompt.id, metadata)
  } finally { try { await project(runtime, data, options.tools) } finally { await runtime.close() } }
}

/** Read only: no model discovery, credential requirement, tool execution, or recovery drive. */
export async function readBrowserPiConversation(storageName: string, data: StoredAgentSession) {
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
  try { await project(runtime, data, new ToolRegistry()) } finally { await runtime.close() }
}
