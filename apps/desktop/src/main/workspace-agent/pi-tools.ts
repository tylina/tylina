import { randomUUID } from 'node:crypto'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/client/stdio'
import { registerCanonicalFileTools, type FileMutationValidation } from '@tylina/agent-harness/file-tools'
import { ToolRegistry, type ToolDefinition, type ToolResult } from '@tylina/agent-tools/registry'
import { batchDependencyError } from '@tylina/agent-tools/batch-dependencies'
import type { McpServerStdio } from '@agentclientprotocol/sdk'
import type { TylinaMcpRendererControl } from './tylina-mcp-renderer-control'
import { TYLINA_MCP_CONTROL_ENV } from './tylina-mcp-app-control'

/** Use the real built-in MCP command gateway and canonical renderer file transactions. No shell or arbitrary filesystem tools. */
export async function createDesktopPiTools({
  server, cwd, workspaceIdentityPath, renderer, validation, clientVersion, revoke, signal
}: {
  server: McpServerStdio
  cwd: string
  workspaceIdentityPath: string
  renderer: TylinaMcpRendererControl
  validation: FileMutationValidation
  clientVersion: string
  revoke(token: string): void
  signal?: AbortSignal
}) {
  const client = new Client({ name: 'Tylina built-in Agent', version: clientVersion })
  const transport = new StdioClientTransport({
    command: server.command, args: server.args, cwd,
    env: { ...getDefaultEnvironment(), ...Object.fromEntries(server.env.map(({ name, value }) => [name, value])) },
    stderr: 'ignore'
  })
  const files = new ToolRegistry()
  registerCanonicalFileTools(files, async (request, signal) => {
    const result = await renderer.request({ ...request, workspaceIdentityPath, requestId: randomUUID() }, signal)
    if (result.kind !== 'file-command') throw new Error('Tylina returned the wrong file command result')
    return result.data
  }, validation)
  const token = server.env.find(({ name }) => name === TYLINA_MCP_CONTROL_ENV.token)?.value
  let closing: Promise<void> | null = null
  const close = () => closing ??= (async () => {
    try { await client.close() }
    finally { if (token) revoke(token) }
  })()
  try {
    await client.connect(transport, { signal: AbortSignal.any([AbortSignal.timeout(20_000), ...(signal ? [signal] : [])]) })
    const listed = await client.listTools({}, { signal })
    const tool = listed.tools.find(entry => entry.name === 'tylina')
    if (!tool || client.getServerVersion()?.name !== 'tylina') throw new Error('The built-in Tylina gateway is unavailable')
    const gateway: ToolDefinition = {
      name: 'tylina', description: tool.description ?? 'Use Tylina document commands',
      inputSchema: tool.inputSchema as ToolDefinition['inputSchema'],
      annotations: { title: tool.annotations?.title ?? 'Tylina', readOnlyHint: false,
        destructiveHint: true, openWorldHint: true, idempotentHint: false }
    }
    return {
      close,
      instructions: client.getInstructions() ?? '',
      tools: {
        definitions: () => [...files.definitions(), gateway],
        async call(name: string, input: unknown, context?: import('@tylina/agent-tools/registry').ToolInvocationContext): Promise<ToolResult> {
          context?.signal?.throwIfAborted()
          if (name !== gateway.name) return files.call(name, input, context)
          const dependency = context?.batch && batchDependencyError(context.batch.calls, context.batch.currentIndex)
          if (dependency) return { isError: true, content: [{ type: 'text', text: 'Tool deferred: ' + dependency }] }
          if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid Tylina command arguments')
          const result = await client.callTool({ name, arguments: input as Record<string, unknown> },
            { signal: context?.signal, timeout: 120_000 })
          if (!Array.isArray(result.content) || result.content.some(item => item.type !== 'text' && item.type !== 'image'))
            throw new Error('The Tylina gateway returned unsupported content')
          return result as ToolResult
        }
      }
    }
  } catch (error) { await close().catch(() => undefined); throw error }
}
