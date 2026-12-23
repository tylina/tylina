import { AgentHarness, BACKGROUND_CONTEXT, DEFAULT_COMPACTION_SETTINGS, JsonlSessionRepo, type AgentHarnessTool, type FileSystem } from '@earendil-works/pi-agent-core'
import { createModels, type Model } from '@earendil-works/pi-ai'
import { type ToolRegistry, type ToolResult } from '@tylina/agent-tools/registry'
import type { ToolBatchCall } from '@tylina/agent-tools/batch-dependencies'
import type { createModelHttp, ModelConnection } from '../http'
import type { ChatMessage, ChatRequest, ChatToolCall } from '../protocol'
import type { AgentTurnEvent } from '../events'
import { createBrowserPiProvider } from './provider'
import { piUserMessage } from './messages'

const context = BACKGROUND_CONTEXT
export interface PiSessionOptions {
  fileSystem: FileSystem
  sessionsRoot: string
  sessionId: string
  rootPath: string
  createIfMissing: boolean
  /** Browser uses an isolated session namespace; native JSONL repo can hold multiple sessions. */
  sharedRepository?: boolean
  model: Model<string>
  http: ReturnType<typeof createModelHttp>
  connection: ModelConnection
  request: Omit<ChatRequest, 'messages' | 'tools'>
  signal: AbortSignal
  images: boolean
  systemPrompt: string
  tools: Pick<ToolRegistry, 'definitions' | 'call'>
  emit(event: AgentTurnEvent): void
  verifyCompletion(): Promise<string | null>
  onAccepted?(): Promise<void>
}

/** The host holds the conversation lock until this runtime and its mutations settle. */
export async function openPiSession(options: PiSessionOptions) {
  const fs = options.fileSystem
  const repo = new JsonlSessionRepo({ fileSystem: fs, sessionsRoot: options.sessionsRoot })
  let harness: Awaited<ReturnType<typeof AgentHarness.create>>['harness'] | undefined
  let failure: unknown = null, response = 0
  const calls = new Map<string, ChatToolCall>()
  const batches = new Map<string, readonly ToolBatchCall[]>()
  // Completion metadata is host-only and intentionally absent from Pi's durable
  // details/model content. Keep it only until the matching live tool_end event.
  const toolMetadata = createPiEphemeralToolMetadata()
  const stop: (() => void)[] = []
  const close = async () => {
    stop.splice(0).forEach((dispose) => dispose())
    try { await harness?.close(context) } finally { try { await repo.close(context) } finally { await fs.cleanup(context) } }
  }
  try {
    const entries = await repo.list({ cwd: options.rootPath }, context)
    if (!options.sharedRepository && (entries.length > 1 || entries.some((entry) => entry.id !== options.sessionId))) throw new Error('The Pi conversation has an invalid storage identity')
    const metadata = entries.find(entry => entry.id === options.sessionId)
    if (!metadata && !options.createIfMissing) throw new Error('The Pi conversation file is missing')
    const session = metadata ? await repo.open(metadata, context) : await repo.create({ cwd: options.rootPath, id: options.sessionId }, context)
    const models = createModels()
    models.setProvider(createBrowserPiProvider({ ...options,
      beforeRequest() {
        if (failure) throw failure
      },
      onImageDelivery(toolCallIds) {
        const history = toolCallIds.flatMap((id) => {
          const historyId = historyIds.get(id)
          return historyId ? [historyId] : []
        })
        if (history.length) {
          options.emit({ type: 'image-delivery', historyIds: history })
        }
      },
      onError(error) { failure = error },
      onUsage(usage) { options.emit({ type: 'usage', usage }) }
    }))
    const tools: AgentHarnessTool<undefined>[] = options.tools.definitions().map((definition) => ({
      name: definition.name, label: definition.annotations.title, description: definition.description,
      parameters: definition.inputSchema as AgentHarnessTool<undefined>['parameters'], replay: 'never', executionMode: 'sequential',
      async execute(id, input, _update, _toolContext, _invocation, toolContext) {
        const signal = AbortSignal.any([options.signal, ...(toolContext.abortSignal ? [toolContext.abortSignal] : [])])
        signal.throwIfAborted()
        if (failure) throw failure
        const batch = batches.get(id)
        const currentIndex = batch?.findIndex((call) => call.id === id) ?? -1
        const result = await options.tools.call(definition.name, input, {
          signal,
          ...(batch && currentIndex >= 0 ? { batch: { calls: batch, currentIndex } } : {}),
        })
        const structured = result.structuredContent as { valid?: boolean; available?: boolean; status?: string } | undefined
        if (result.isError || structured?.valid === false || structured?.available === false ||
          structured?.status === 'failed' || structured?.status === 'unavailable') {
          throw new Error(result.content.filter((part) => part.type === 'text').map((part) => part.text).join('\n').slice(0, 256 * 1024))
        }
        toolMetadata.remember(id, result)
        return {
          content: result.content,
          details: piToolDetails(definition.name, result.structuredContent)
        }
      }
    }))
    const attached = await AgentHarness.create({ session, models, model: options.model, tools,
      systemPrompt: options.systemPrompt, toolExecution: 'sequential', retry: { enabled: false, maxRetries: 0, baseDelayMs: 0 },
      // Never invent a provider capacity. When the API advertises a positive
      // context window, Pi's own threshold/overflow compaction is enabled;
      // otherwise disable only Pi's threshold trigger and pass history through
      // unchanged until the provider gives an explicit overflow signal.
      compaction: options.model.contextWindow > 0
        ? DEFAULT_COMPACTION_SETTINGS
        : { ...DEFAULT_COMPACTION_SETTINGS, enabled: false } }, context)
    harness = attached.harness
    const lane = await harness.lane('main', context)
    const snapshot = await lane.watch(context)
    const historyIds = new Map<string, string>()
    const remember = (id: string, name: string, args: unknown, entryId?: string,
      batch?: readonly ToolBatchCall[]) => {
      if (entryId) historyIds.set(id, `${entryId}:${id}`)
      const call: ChatToolCall = { id, type: 'function', function: { name, arguments: JSON.stringify(args) } }
      calls.set(id, call)
      if (batch) batches.set(id, batch)
      return call
    }
    for (const entry of snapshot.snapshot.transcript) {
      if (entry.type !== 'message' || entry.message.role !== 'assistant') continue
      const toolCalls = entry.message.content.filter((call) => call.type === 'toolCall')
      const batch = toolCalls.map((call) => ({ id: call.id, name: call.name, input: call.arguments }))
      for (const call of toolCalls) remember(call.id, call.name, call.arguments, entry.id, batch)
    }
    for (const tool of snapshot.snapshot.operation?.runningTools ?? []) remember(tool.toolCallId, tool.toolName, tool.args)
    snapshot.unsubscribe()
    stop.push(harness.events.on('entry_added', (event) => {
      if (event.entry.type !== 'message' || event.entry.message.role !== 'assistant') return
      const toolCalls = event.entry.message.content.filter((call) => call.type === 'toolCall')
      const batch = toolCalls.map((call) => ({ id: call.id, name: call.name, input: call.arguments }))
      for (const call of toolCalls) remember(call.id, call.name, call.arguments, event.entry.id, batch)
    }))
    stop.push(harness.events.on('message_start', (event) => { if (event.message.role === 'assistant') response++ }))
    stop.push(harness.events.on('message_update', (event) => {
      if (event.event.type === 'text_delta' || event.event.type === 'thinking_delta') options.emit({ type: 'delta', response,
        delta: { kind: event.event.type === 'text_delta' ? 'content' : 'reasoning', text: event.event.delta } })
    }))
    stop.push(harness.events.on('tool_start', (event) => {
      const call = calls.get(event.toolCallId) ?? remember(event.toolCallId, event.toolName, event.args)
      options.emit({ type: 'tool', call, historyId: historyIds.get(event.toolCallId), status: 'running' })
    }))
    stop.push(harness.events.on('tool_end', (event) => {
      // Recovery can settle a previously started tool without a new tool_start event.
      const call = calls.get(event.toolCallId)
      if (!call) { failure ??= new Error('The Pi tool result has no matching request'); return }
      const metadata = toolMetadata.take(event.toolCallId)
      options.emit({ type: 'tool', call, historyId: historyIds.get(event.toolCallId), status: event.isError ? 'failed' : 'completed', result: {
        content: event.result.content, structuredContent: event.result.details, isError: event.isError,
        ...(metadata ? { _meta: metadata } : {})
      } as ToolResult })
    }))
    return {
      harness, lane, open: attached.open, close,
      async prompt(content: Extract<ChatMessage, { role: 'user' }>['content'], operationId: string,
        metadata?: object) {
        options.signal.throwIfAborted()
        // A new user prompt explicitly ends an orphaned operation without replaying its effects.
        for (const previous of attached.open) {
          if (previous.lane !== 'main') throw new Error('This conversation contains an unsupported background lane')
          const aborted = await lane.requestAbort(previous.operationId, context)
          if (!aborted.ok) throw aborted.error
          const settled = await lane.drive({ operationId: previous.operationId }, context)
          if (!settled.ok) throw settled.error
        }
        attached.open.length = 0
        await lane.setModel({ provider: options.model.provider, modelId: options.model.id }, context)
        let prompt = content
        for (let verification = 0; verification <= 2; verification++) {
          options.signal.throwIfAborted()
          const accepted = await lane.accept({ kind: 'prompt', operationId: verification ? `${operationId}:verify:${verification}` : operationId,
            prompt: Object.assign(piUserMessage(prompt), verification ? { tylinaVerification: prompt } : metadata ? { tylinaPrompt: metadata } : {}) }, context)
          if (!accepted.ok) throw accepted.error
          if (verification === 0) await options.onAccepted?.()
          let cancellation: Promise<unknown> | null = null
          const cancel = () => { cancellation ??= lane.requestAbort(accepted.value.operationId, context).catch((error) => { failure ??= error }) }
          options.signal.addEventListener('abort', cancel, { once: true })
          if (options.signal.aborted) cancel()
          try {
            const result = await lane.drive({ operationId: accepted.value.operationId }, context)
            options.signal.throwIfAborted()
            if (failure) throw failure
            if (!result.ok) throw result.error
            if (result.value.kind !== 'settled') throw new Error('The Agent suspended unexpectedly')
            if (result.value.outcome.status !== 'completed') throw failure ?? new Error('The Pi response did not complete')
          } finally { options.signal.removeEventListener('abort', cancel); await cancellation }
          const instruction = await options.verifyCompletion()
          options.signal.throwIfAborted()
          if (!instruction) return
          if (verification === 2) throw new Error('The Agent did not verify the final document; review the diagnostics before continuing')
          options.emit({ type: 'verification', instruction })
          prompt = 'Tylina completion check: ' + instruction
        }
      }
    }
  } catch (error) { await close().catch(() => undefined); throw error }
}

/** Bridges one live Pi event only; metadata never enters transcript details or model content. */
export function createPiEphemeralToolMetadata() {
  const metadata = new Map<string, ToolResult['_meta']>()
  return {
    remember(toolCallId: string, result: ToolResult): void {
      if (result._meta) metadata.set(toolCallId, result._meta)
      else metadata.delete(toolCallId)
    },
    take(toolCallId: string): ToolResult['_meta'] {
      const result = metadata.get(toolCallId)
      metadata.delete(toolCallId)
      return result
    }
  }
}

function piToolDetails(name: string, value: object | undefined): object {
  if (name !== 'read' || !value || !('lines' in value)) return value ?? {}
  const { lines: _, ...metadata } = value as Record<string, unknown>
  return metadata
}
