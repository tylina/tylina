import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/client/stdio'
import { createTylinaCommandClient } from '@tylina/agent-tools/commands'
import type { ToolAnnotations, ToolResult } from '@tylina/agent-tools/registry'
import { readTylinaConnectionFile } from '../connection-file'

export { createTylinaCommandClient } from '@tylina/agent-tools/commands'

export interface TylinaCommandEndpoint {
  tool: { name: 'tylina'; description?: string; inputSchema: Record<string, unknown>; annotations?: Partial<ToolAnnotations> }
  instructions?: string
}
export interface TylinaCommandConnection extends ReturnType<typeof createTylinaCommandClient> {
  describe(): Promise<TylinaCommandEndpoint>
  close(): Promise<void>
}

export type TylinaCommandConnectionOptions = ({
  url: string | URL
  headers?: Record<string, string>
} | {
  command: string
  args?: string[]
  cwd?: string
  env?: Record<string, string>
}) & { signal?: AbortSignal }

/** Read only the explicitly selected file's Tylina server; no automatic project discovery or other server launches. */
export async function connectTylinaFromConfigFile(path: string, options: { signal?: AbortSignal } = {}): Promise<TylinaCommandConnection> {
  return connectTylinaCommands({ ...await readTylinaConnectionFile(path, options.signal), signal: options.signal })
}

/** Connect to an explicitly granted live-editor endpoint; never discover or retarget another window silently. */
export async function connectTylinaCommands(options: TylinaCommandConnectionOptions): Promise<TylinaCommandConnection> {
  options.signal?.throwIfAborted()
  if ('url' in options && 'command' in options) throw new Error('Choose an HTTP endpoint or a stdio command')
  let transport: StreamableHTTPClientTransport | StdioClientTransport
  let terminateSession: (() => Promise<void>) | undefined
  if ('url' in options) {
    const url = new URL(options.url)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash) {
      throw new Error('Use an HTTP(S) MCP endpoint without URL credentials or a fragment')
    }
    const http = new StreamableHTTPClientTransport(url, { requestInit: { headers: options.headers } })
    transport = http; terminateSession = () => http.terminateSession()
  } else {
    if (typeof options.command !== 'string' || !options.command.trim()) throw new Error('An explicit stdio executable is required')
    transport = new StdioClientTransport({ command: options.command, args: options.args, cwd: options.cwd,
      env: { ...getDefaultEnvironment(), ...options.env }, stderr: 'ignore' })
  }
  const client = new Client({ name: 'tylina-sdk', version: '1' })
  let closing: Promise<void> | undefined
  const close = () => {
    if (closing) return closing
    options.signal?.removeEventListener('abort', abort)
    // Legacy HTTP sessions outlive an individual fetch. End this client's session before closing
    // its transport, so pending server work and the session slot are released as well.
    // Modern, sessionless transports implement terminateSession as a no-op.
    closing = (async () => {
      const deadline = setTimeout(() => { void client.close().catch(() => undefined) }, 2000)
      try { await terminateSession?.() }
      catch { /* A dead endpoint cannot acknowledge shutdown; never retry its work. */ }
      finally { clearTimeout(deadline); await client.close() }
    })()
    return closing
  }
  const abort = () => { void close().catch(() => undefined) }
  options.signal?.addEventListener('abort', abort, { once: true })
  try {
    await client.connect(transport, { signal: options.signal })
    options.signal?.throwIfAborted()
    const commands = createTylinaCommandClient(async (name, input, context) => {
      options.signal?.throwIfAborted()
      const signals = [options.signal, context?.signal].filter((signal): signal is AbortSignal => Boolean(signal))
      const result = await client.callTool({ name, arguments: input as Record<string, unknown> }, {
        signal: signals.length ? AbortSignal.any(signals) : undefined, timeout: 120_000
      })
      if (!Array.isArray(result.content) || result.content.some((item) => item.type !== 'text' && item.type !== 'image')) {
        throw new Error('The Tylina endpoint returned unsupported tool content')
      }
      return result as ToolResult
    })
    return { ...commands, close,
      /** Read only this endpoint's gateway definition; unrelated MCP tools are never forwarded. */
      async describe(): Promise<TylinaCommandEndpoint> {
        options.signal?.throwIfAborted()
        const result = await client.listTools({}, { signal: options.signal })
        const tool = result.tools.find((tool) => tool.name === 'tylina')
        if (!tool) throw new Error('This endpoint does not expose the Tylina command gateway')
        return { tool: { name: 'tylina', description: tool.description, inputSchema: tool.inputSchema,
          annotations: tool.annotations }, instructions: client.getInstructions() }
      }
    }
  } catch (error) { await close().catch(() => undefined); throw error }
}
