import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { createTylinaCommandClient } from '@tylina/agent-tools/commands'
import type { ToolResult } from '@tylina/agent-tools/registry'

export { createTylinaCommandClient } from '@tylina/agent-tools/commands'

/** Connect to an explicitly granted live-editor endpoint; never discover or retarget another window silently. */
export async function connectTylinaCommands(options: {
  url: string | URL
  headers?: Record<string, string>
  signal?: AbortSignal
}) {
  options.signal?.throwIfAborted()
  const url = new URL(options.url)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash) {
    throw new Error('Use an HTTP(S) MCP endpoint without URL credentials or a fragment')
  }
  const client = new Client({ name: 'tylina-sdk', version: '1' })
  const transport = new StreamableHTTPClientTransport(url, { requestInit: { headers: options.headers } })
  const close = () => { options.signal?.removeEventListener('abort', abort); return client.close() }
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
    return { ...commands, close }
  } catch (error) { await close().catch(() => undefined); throw error }
}
